import ipaddress
import json
import socket
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from urllib.parse import urlsplit

import httpx
from sqlalchemy import or_, select, text
from sqlalchemy.orm import Session

from ..config import settings
from ..errors import invalid
from ..models import Endpoint, Incident, ProbeResult, now
from ..security import decrypt
from .common import owned
from .incidents import OPEN, add_event, confirm, open_incident, transition


@dataclass
class Outcome:
    outcome: str  # success | failure | monitor_error
    status_code: int | None = None
    latency_ms: int | None = None
    evidence: dict = field(default_factory=dict)


def check_target(url: str):
    """Block probes into private networks."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise invalid("url", "only http and https URLs can be probed")
    if settings().allow_private_probe_targets:
        return
    try:
        addresses = {a[4][0] for a in socket.getaddrinfo(parts.hostname, parts.port or 443)}
    except OSError:
        return  # unresolvable is reported by the probe itself
    if any(not ipaddress.ip_address(a.split("%")[0]).is_global for a in addresses):
        raise invalid("url", "target resolves to a private address")


def _monitor_online() -> bool:
    url = settings().monitor_control_url
    if not url:
        return True
    try:
        httpx.get(url, timeout=5)
        return True
    except httpx.HTTPError:
        return False


def probe(endpoint: Endpoint) -> Outcome:
    headers = json.loads(decrypt(endpoint.headers_encrypted)) if endpoint.headers_encrypted else {}
    started = time.monotonic()
    try:
        check_target(endpoint.url)
        response = httpx.request(endpoint.method, endpoint.url, headers=headers,
                                 timeout=endpoint.timeout_ms / 1000, follow_redirects=False)
    except httpx.HTTPError as error:
        kind = type(error).__name__
        return Outcome("failure" if _monitor_online() else "monitor_error", evidence={"error": kind})
    except Exception as error:  # our fault, never the target's
        return Outcome("monitor_error", evidence={"error": type(error).__name__})
    latency = int((time.monotonic() - started) * 1000)
    body_ok = not endpoint.expected_body or endpoint.expected_body in response.text
    ok = response.status_code == endpoint.expected_status and body_ok
    evidence = {} if ok else {"expected_status": endpoint.expected_status, "body_matched": body_ok}
    return Outcome("success" if ok else "failure", response.status_code, latency, evidence)


def _scope_incident(db, endpoint):
    return db.scalar(select(Incident).where(
        Incident.provider_id == endpoint.provider_id, Incident.service_id == endpoint.service_id,
        Incident.component_id == endpoint.component_id, Incident.status.in_(OPEN)).with_for_update())


def _others_failing(db, endpoint) -> bool:
    return db.scalar(select(Endpoint.id).where(
        Endpoint.provider_id == endpoint.provider_id, Endpoint.service_id == endpoint.service_id,
        Endpoint.component_id == endpoint.component_id, Endpoint.id != endpoint.id, Endpoint.active,
        or_(Endpoint.health == "unhealthy", Endpoint.consecutive_failures > 0)).limit(1)) is not None


def record(db: Session, provider_id, endpoint_id, outcome: Outcome, at: datetime | None = None) -> Incident | None:
    """Store a probe and move the incident. Returns the incident if this probe changed it."""
    at = at or now()
    service_id = owned(db, Endpoint, provider_id, endpoint_id).service_id
    # One writer per service, so sibling endpoints cannot race.
    db.execute(text("select pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": str(service_id)})
    endpoint = owned(db, Endpoint, provider_id, endpoint_id, lock=True)
    if endpoint.last_probed_at and at <= endpoint.last_probed_at:
        return None  # duplicate or out-of-order delivery
    db.add(ProbeResult(provider_id=provider_id, endpoint_id=endpoint.id, probed_at=at, outcome=outcome.outcome,
                       status_code=outcome.status_code, latency_ms=outcome.latency_ms,
                       source=endpoint.probe_source, evidence=outcome.evidence))
    endpoint.last_probed_at = at
    if outcome.outcome == "monitor_error":
        return None

    failed = outcome.outcome == "failure"
    streak = endpoint.consecutive_failures if failed else endpoint.consecutive_successes
    if not streak:
        endpoint.streak_started_at = at
    endpoint.consecutive_failures = streak + 1 if failed else 0
    endpoint.consecutive_successes = 0 if failed else streak + 1
    evidence = {"endpoint_id": str(endpoint.id), "status_code": outcome.status_code, "at": at.isoformat(), **outcome.evidence}
    incident = _scope_incident(db, endpoint)

    if failed:
        confirmed = endpoint.consecutive_failures >= endpoint.failure_threshold
        if confirmed:
            endpoint.health = "unhealthy"
        if incident is None:
            incident = open_incident(db, provider_id=provider_id, service_id=endpoint.service_id,
                                     component_id=endpoint.component_id, started_at=endpoint.streak_started_at,
                                     source="probe", note="probe failed", evidence=evidence)
            if confirmed:
                confirm(db, incident, "failure threshold reached", evidence=evidence)
            return incident
        if confirmed and incident.status != "confirmed":
            confirm(db, incident, "failure threshold reached", evidence=evidence)
            return incident
        if incident.status == "detected":
            transition(db, incident, "verifying", "repeat failure", evidence=evidence)
            return incident
        return None

    if incident and incident.source != "probe":
        incident = None
    if incident and incident.status in ("detected", "verifying"):
        endpoint.health = "healthy"
        if not _others_failing(db, endpoint):
            add_event(db, incident, incident.status, "recovered before confirmation", evidence=evidence)
            transition(db, incident, "dismissed", "false positive", evidence=evidence)
            return incident
    elif endpoint.consecutive_successes >= endpoint.recovery_threshold or endpoint.health != "unhealthy":
        endpoint.health = "healthy"
        recovered = endpoint.consecutive_successes >= endpoint.recovery_threshold
        if incident and recovered and not _others_failing(db, endpoint):
            transition(db, incident, "resolved", "recovery verified", evidence=evidence,
                       ended_at=endpoint.streak_started_at)
            return incident
    return None


def due_endpoints(db: Session):
    at = now()
    rows = db.execute(select(Endpoint.provider_id, Endpoint.id, Endpoint.last_probed_at, Endpoint.interval_seconds)
                      .where(Endpoint.active))
    return [(p, e) for p, e, last, every in rows if last is None or at - last >= timedelta(seconds=every)]
