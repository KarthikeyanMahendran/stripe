from datetime import datetime

from sqlalchemy.orm import Session

from ..errors import conflict
from ..models import Incident, IncidentEvent, now
from . import alerts
from .common import notify

OPEN = ("detected", "verifying", "confirmed")
ALLOWED = {
    "detected": {"verifying", "dismissed"},
    "verifying": {"confirmed", "dismissed"},
    "confirmed": {"resolved"},
    "resolved": {"evaluated"},
}


def add_event(db: Session, incident: Incident, from_status, note="", actor_id=None, evidence=None):
    db.add(IncidentEvent(provider_id=incident.provider_id, incident_id=incident.id, from_status=from_status,
                         to_status=incident.status, actor_user_id=actor_id, note=note, evidence=evidence or {},
                         created_at=now()))


def open_incident(db: Session, *, provider_id, service_id, component_id, started_at, source, note="", actor_id=None, evidence=None):
    incident = Incident(provider_id=provider_id, service_id=service_id, component_id=component_id,
                        status="detected", started_at=started_at, source=source, summary=note)
    db.add(incident)
    db.flush()
    add_event(db, incident, None, note, actor_id, evidence)
    return incident


def transition(db: Session, incident: Incident, to: str, note="", actor_id=None, evidence=None, ended_at: datetime | None = None):
    if to not in ALLOWED.get(incident.status, ()):
        raise conflict("invalid_transition", f"cannot move incident from {incident.status} to {to}")
    before, incident.status = incident.status, to
    if to == "resolved":
        incident.ended_at = max(ended_at or now(), incident.started_at)
    add_event(db, incident, before, note, actor_id, evidence)
    if to == "confirmed":
        notify(db, incident.provider_id, "incident_confirmed", f"Incident confirmed, started {incident.started_at.isoformat()}")
    if to in ("confirmed", "resolved"):
        alerts.queue(db, incident, f"incident_{to}")


def confirm(db: Session, incident: Incident, note="", actor_id=None, evidence=None):
    if incident.status == "detected":
        transition(db, incident, "verifying", note, actor_id, evidence)
    transition(db, incident, "confirmed", note, actor_id, evidence)
