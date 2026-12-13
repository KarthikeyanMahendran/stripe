"""Tells clients about outages: one outbox row per client, sent by the worker."""
import hashlib
import hmac
import json
import time
from datetime import timedelta

import httpx
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..errors import DomainError
from ..models import ClientAlert, Customer, Provider, Service, Subscription, now
from ..security import decrypt

MAX_ATTEMPTS = 8
TYPES = {"incident_confirmed": "incident.confirmed", "incident_resolved": "incident.resolved"}


def default_message(incident, service_name: str, kind: str) -> str:
    if kind == "incident_confirmed" or incident.ended_at is None:
        return (f"We have confirmed a disruption to {service_name} that started at "
                f"{incident.started_at:%Y-%m-%d %H:%M} UTC. We are working on it.")
    minutes = max(1, round((incident.ended_at - incident.started_at).total_seconds() / 60))
    return (f"{service_name} has recovered after about {minutes} minute{'s' if minutes != 1 else ''}. "
            "Any SLA credit due under your agreement will be calculated and shown in your portal.")


def client_summary(incident, service_name: str) -> str:
    """What a client may read. Never the internal summary."""
    if incident.client_message:
        return incident.client_message
    kind = "incident_confirmed" if incident.status == "confirmed" else "incident_resolved"
    return default_message(incident, service_name, kind)


def affected_subscriptions(db: Session, incident) -> list[Subscription]:
    end = (incident.ended_at or now()).date()
    query = select(Subscription).where(
        Subscription.provider_id == incident.provider_id, Subscription.service_id == incident.service_id,
        Subscription.starts_on <= end,
        or_(Subscription.ends_on.is_(None), Subscription.ends_on >= incident.started_at.date()),
    ).order_by(Subscription.created_at, Subscription.id)
    return [s for s in db.scalars(query) if incident.component_id is None or s.component_id in (None, incident.component_id)]


def queue(db: Session, incident, kind: str):
    provider = db.get(Provider, incident.provider_id)
    service = db.get(Service, incident.service_id)
    payload = {
        "type": TYPES[kind], "incident_id": str(incident.id), "service": service.name,
        "started_at": incident.started_at.isoformat(),
        "ended_at": incident.ended_at.isoformat() if incident.ended_at else None,
        "message": incident.client_message or default_message(incident, service.name, kind),
    }
    seen = set()
    for sub in affected_subscriptions(db, incident):
        if sub.customer_id in seen:
            continue
        seen.add(sub.customer_id)
        if db.scalar(select(ClientAlert.id).where(ClientAlert.customer_id == sub.customer_id,
                                                  ClientAlert.incident_id == incident.id, ClientAlert.kind == kind)):
            continue
        customer = db.get(Customer, sub.customer_id)
        status = "suppressed" if provider.shadow_mode else "pending" if customer.alert_webhook_url else "not_configured"
        db.add(ClientAlert(provider_id=incident.provider_id, customer_id=customer.id, incident_id=incident.id,
                           kind=kind, payload=payload, status=status,
                           next_attempt_at=now() if status == "pending" else None))
    db.flush()


def sign(secret: str, body: str, stamp: int) -> str:
    return hmac.new(secret.encode(), f"{stamp}.{body}".encode(), hashlib.sha256).hexdigest()


def _send(alert: ClientAlert, customer: Customer) -> str | None:
    """Returns an error, or None when the client accepted it."""
    from .monitoring import check_target  # avoids an import cycle

    try:
        check_target(customer.alert_webhook_url)
    except DomainError as error:
        return error.message
    body = json.dumps({"id": str(alert.id), "created_at": alert.created_at.isoformat(), **alert.payload},
                      separators=(",", ":"))
    stamp = int(time.time())
    headers = {"content-type": "application/json",
               "breachback-signature": f"t={stamp},v1={sign(decrypt(customer.alert_secret_encrypted), body, stamp)}"}
    try:
        response = httpx.post(customer.alert_webhook_url, content=body, headers=headers, timeout=10,
                              follow_redirects=False)
    except httpx.HTTPError as error:
        return type(error).__name__
    return None if 200 <= response.status_code < 300 else f"HTTP {response.status_code}"


def deliver_due(db: Session, limit: int = 20) -> int:
    rows = db.scalars(select(ClientAlert).where(ClientAlert.status == "pending", ClientAlert.next_attempt_at <= now())
                      .order_by(ClientAlert.next_attempt_at).limit(limit).with_for_update(skip_locked=True)).all()
    claimed = []
    for alert in rows:  # claim first, so a crash mid-send only delays the retry
        alert.attempts += 1
        alert.next_attempt_at = now() + timedelta(seconds=min(30 * 2 ** (alert.attempts - 1), 3600))
        claimed.append(alert.id)
    db.commit()
    sent = 0
    for alert_id in claimed:
        alert = db.get(ClientAlert, alert_id)
        customer = db.get(Customer, alert.customer_id)
        if not customer.alert_webhook_url:
            alert.status, alert.next_attempt_at = "not_configured", None
        elif (error := _send(alert, customer)) is None:
            alert.status, alert.sent_at, alert.last_error, alert.next_attempt_at = "sent", now(), None, None
            sent += 1
        else:
            alert.last_error = error
            if alert.attempts >= MAX_ATTEMPTS:
                alert.status, alert.next_attempt_at = "failed", None
        db.commit()
    return sent
