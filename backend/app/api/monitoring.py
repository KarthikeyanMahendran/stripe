from fastapi import APIRouter
from sqlalchemy import select

from ..errors import invalid
from ..models import Component, Endpoint, Incident, IncidentEvent, MaintenanceWindow, ProbeResult, Service, now
from ..security import encrypt
from ..services import alerts, impact, monitoring, pipeline
from ..services.common import audit, owned
from ..services.incidents import OPEN, add_event, confirm, open_incident, transition
from .deps import DB, Admin, Limit, Staff
from .schemas import (ClientMessageIn, EndpointIn, EndpointOut, Id, ImpactOut, IncidentDetail, IncidentIn, IncidentOut, IncidentStatus, MaintenanceIn,
                      MaintenanceOut, ProbeOut, ResolveIn, ServiceIn, ServiceOut, VerifyIn)

router = APIRouter(prefix="/api")


def _service_out(db, service) -> ServiceOut:
    components = db.scalars(select(Component).where(
        Component.provider_id == service.provider_id, Component.service_id == service.id).order_by(Component.name))
    return ServiceOut.model_validate({"id": service.id, "name": service.name, "description": service.description,
                                      "components": list(components)}, from_attributes=True)


def _endpoint_out(endpoint) -> EndpointOut:
    out = EndpointOut.model_validate(endpoint)
    out.has_headers = endpoint.headers_encrypted is not None
    return out


@router.post("/services", response_model=ServiceOut, status_code=201, tags=["services"])
def create_service(body: ServiceIn, db: DB, user: Admin):
    service = Service(provider_id=user.provider_id, name=body.name, description=body.description)
    db.add(service)
    db.flush()
    db.add_all(Component(provider_id=user.provider_id, service_id=service.id, name=n) for n in body.components)
    audit(db, user.provider_id, user.id, "service.created", service)
    db.commit()
    return _service_out(db, service)


@router.get("/services", response_model=list[ServiceOut], tags=["services"])
def list_services(db: DB, user: Staff):
    rows = db.scalars(select(Service).where(Service.provider_id == user.provider_id).order_by(Service.name))
    return [_service_out(db, s) for s in rows]


@router.get("/services/{service_id}", response_model=ServiceOut, tags=["services"])
def get_service(service_id: Id, db: DB, user: Staff):
    return _service_out(db, owned(db, Service, user.provider_id, service_id))


@router.post("/services/{service_id}/endpoints", response_model=EndpointOut, status_code=201, tags=["services"])
def create_endpoint(service_id: Id, body: EndpointIn, db: DB, user: Admin):
    owned(db, Service, user.provider_id, service_id)
    if body.component_id and owned(db, Component, user.provider_id, body.component_id).service_id != service_id:
        raise invalid("component", "component belongs to another service")
    monitoring.check_target(body.url)
    endpoint = Endpoint(provider_id=user.provider_id, service_id=service_id,
                        headers_encrypted=encrypt(body.headers) if body.headers else None,
                        **body.model_dump(exclude={"headers"}))
    db.add(endpoint)
    db.flush()
    audit(db, user.provider_id, user.id, "endpoint.created", endpoint, {"url": endpoint.url})
    db.commit()
    return _endpoint_out(endpoint)


@router.post("/services/{service_id}/probe", tags=["services"])
def probe_service(service_id: Id, db: DB, user: Admin) -> list[dict]:
    """Probe every active endpoint now."""
    owned(db, Service, user.provider_id, service_id)
    ids = list(db.scalars(select(Endpoint.id).where(
        Endpoint.provider_id == user.provider_id, Endpoint.service_id == service_id, Endpoint.active)))
    results = []
    for endpoint_id in ids:
        outcome = pipeline.probe_endpoint(db, user.provider_id, endpoint_id)
        results.append({"endpoint_id": endpoint_id, "outcome": outcome.outcome, "status_code": outcome.status_code,
                        "latency_ms": outcome.latency_ms})
    return results


@router.get("/services/{service_id}/health", tags=["services"])
def service_health(service_id: Id, db: DB, user: Staff) -> dict:
    owned(db, Service, user.provider_id, service_id)
    endpoints = list(db.scalars(select(Endpoint).where(
        Endpoint.provider_id == user.provider_id, Endpoint.service_id == service_id)))
    incidents = list(db.scalars(select(Incident).where(
        Incident.provider_id == user.provider_id, Incident.service_id == service_id, Incident.status.in_(OPEN))))
    probes = db.scalars(select(ProbeResult).where(
        ProbeResult.provider_id == user.provider_id, ProbeResult.endpoint_id.in_([e.id for e in endpoints]))
        .order_by(ProbeResult.probed_at.desc()).limit(50))
    states = {e.health for e in endpoints if e.active}
    status = "unhealthy" if "unhealthy" in states else "healthy" if states == {"healthy"} else "unknown"
    return {"status": status, "endpoints": [_endpoint_out(e) for e in endpoints],
            "open_incidents": [IncidentOut.model_validate(i) for i in incidents],
            "recent_probes": [ProbeOut.model_validate(p) for p in probes]}


@router.post("/services/{service_id}/maintenance", response_model=MaintenanceOut, status_code=201, tags=["services"])
def create_maintenance(service_id: Id, body: MaintenanceIn, db: DB, user: Admin):
    owned(db, Service, user.provider_id, service_id)
    if body.ends_at <= body.starts_at:
        raise invalid("window", "ends_at must be after starts_at")
    # A supplied announcement time is kept in the audit log with the recording time.
    window = MaintenanceWindow(provider_id=user.provider_id, service_id=service_id, starts_at=body.starts_at,
                               ends_at=body.ends_at, announced_at=min(body.announced_at or now(), now()), description=body.description)
    db.add(window)
    db.flush()
    audit(db, user.provider_id, user.id, "maintenance.created", window,
          {"announced_at": window.announced_at.isoformat(), "recorded_at": now().isoformat()})
    db.commit()
    return window


@router.get("/services/{service_id}/maintenance", response_model=list[MaintenanceOut], tags=["services"])
def list_maintenance(service_id: Id, db: DB, user: Staff):
    return list(db.scalars(select(MaintenanceWindow).where(
        MaintenanceWindow.provider_id == user.provider_id, MaintenanceWindow.service_id == service_id)
        .order_by(MaintenanceWindow.starts_at.desc())))


@router.get("/incidents", response_model=list[IncidentOut], tags=["incidents"])
def list_incidents(db: DB, user: Staff, service_id: Id | None = None, status: IncidentStatus | None = None,
                   limit: Limit = 100):
    query = select(Incident).where(Incident.provider_id == user.provider_id)
    if service_id:
        query = query.where(Incident.service_id == service_id)
    if status:
        query = query.where(Incident.status == status)
    return list(db.scalars(query.order_by(Incident.started_at.desc()).limit(limit)))


def _detail(db, incident) -> IncidentDetail:
    events = list(db.scalars(select(IncidentEvent).where(
        IncidentEvent.provider_id == incident.provider_id, IncidentEvent.incident_id == incident.id)
        .order_by(IncidentEvent.created_at)))
    base = IncidentOut.model_validate(incident).model_dump()
    return IncidentDetail.model_validate({**base, "events": events}, from_attributes=True)


@router.post("/incidents", response_model=IncidentDetail, status_code=201, tags=["incidents"])
def report_incident(body: IncidentIn, db: DB, user: Admin):
    """Record an outage from a trusted source."""
    owned(db, Service, user.provider_id, body.service_id)
    if body.component_id and owned(db, Component, user.provider_id, body.component_id).service_id != body.service_id:
        raise invalid("component", "component belongs to another service")
    if (body.ended_at or body.started_at) > now():
        raise invalid("future", "incidents cannot be in the future")
    if body.ended_at is None and db.scalar(select(Incident.id).where(
            Incident.provider_id == user.provider_id, Incident.service_id == body.service_id,
            Incident.component_id == body.component_id, Incident.status.in_(OPEN))):
        raise invalid("already_open", "an incident is already open for this scope")
    # A finished outage is stored as resolved, so it never takes the open slot.
    if body.ended_at:
        incident = Incident(provider_id=user.provider_id, service_id=body.service_id, component_id=body.component_id,
                            status="resolved", started_at=body.started_at, ended_at=body.ended_at, source="manual",
                            summary=body.note, client_message=body.client_message or "")
        db.add(incident)
        db.flush()
        add_event(db, incident, None, body.note, user.id)
        alerts.queue(db, incident, "incident_resolved")
    else:
        incident = open_incident(db, provider_id=user.provider_id, service_id=body.service_id,
                                 component_id=body.component_id, started_at=body.started_at, source="manual",
                                 note=body.note, actor_id=user.id)
        incident.client_message = body.client_message or ""
        confirm(db, incident, body.note, user.id)
    audit(db, user.provider_id, user.id, "incident.reported", incident, {"note": body.note})
    db.commit()
    if body.ended_at:
        pipeline.evaluate_after_resolve(db, user.provider_id, incident.id, user.id)
    return _detail(db, owned(db, Incident, user.provider_id, incident.id))


@router.get("/incidents/{incident_id}", response_model=IncidentDetail, tags=["incidents"])
def get_incident(incident_id: Id, db: DB, user: Staff):
    return _detail(db, owned(db, Incident, user.provider_id, incident_id))


@router.post("/incidents/{incident_id}/verify", response_model=IncidentDetail, tags=["incidents"])
def verify_incident(incident_id: Id, body: VerifyIn, db: DB, user: Admin):
    incident = owned(db, Incident, user.provider_id, incident_id, lock=True)
    if body.client_message is not None:
        incident.client_message = body.client_message.strip()
    if body.decision == "confirm":
        confirm(db, incident, body.note or "confirmed manually", user.id)
    else:
        transition(db, incident, "dismissed", body.note or "dismissed manually", user.id)
    audit(db, user.provider_id, user.id, f"incident.{body.decision}", incident, {"note": body.note})
    db.commit()
    return _detail(db, incident)


@router.post("/incidents/{incident_id}/resolve", response_model=IncidentDetail, tags=["incidents"])
def resolve_incident(incident_id: Id, body: ResolveIn, db: DB, user: Admin):
    incident = owned(db, Incident, user.provider_id, incident_id, lock=True)
    if body.ended_at and not incident.started_at < body.ended_at <= now():
        raise invalid("ended_at", "ended_at must be after the start and not in the future")
    if body.client_message is not None:
        incident.client_message = body.client_message.strip()
    transition(db, incident, "resolved", body.note or "resolved manually", user.id, ended_at=body.ended_at)
    audit(db, user.provider_id, user.id, "incident.resolved", incident, {"note": body.note})
    db.commit()
    pipeline.evaluate_after_resolve(db, user.provider_id, incident.id, user.id)
    return _detail(db, owned(db, Incident, user.provider_id, incident_id))


@router.post("/incidents/{incident_id}/client-message", response_model=IncidentDetail, tags=["incidents"])
def set_client_message(incident_id: Id, body: ClientMessageIn, db: DB, user: Admin):
    """What clients see in alerts and the portal. Alerts already sent keep their text."""
    incident = owned(db, Incident, user.provider_id, incident_id, lock=True)
    incident.client_message = body.message.strip()
    audit(db, user.provider_id, user.id, "incident.client_message", incident, {"message": incident.client_message})
    db.commit()
    return _detail(db, incident)


@router.get("/incidents/{incident_id}/impact", response_model=ImpactOut, tags=["incidents"])
def incident_impact(incident_id: Id, db: DB, user: Staff):
    """Affected clients, revenue at risk, and credit and goodwill so far. Writes nothing."""
    return impact.incident_impact(db, user.provider_id, incident_id)
