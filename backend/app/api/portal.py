"""Customer view: only the signed-in customer's data, and never internal notes."""
import uuid

from fastapi import APIRouter
from sqlalchemy import or_, select

from ..models import ClientAlert, CreditEntry, Customer, Incident, SettlementBatch, Service, Subscription
from ..services import alerts, settlement
from ..services.common import owned
from .deps import DB, Portal
from .schemas import PortalAlert, PortalCredit, PortalIncident, PortalService

router = APIRouter(prefix="/api/portal", tags=["portal"])


def _subscriptions(db, user):
    return list(db.scalars(select(Subscription).where(
        Subscription.provider_id == user.provider_id, Subscription.customer_id == user.customer_id)))


def _visible(subs):
    return or_(*[
        (Incident.service_id == s.service_id)
        & (True if s.component_id is None else or_(Incident.component_id.is_(None), Incident.component_id == s.component_id))
        for s in subs
    ])


def _service_names(db, user, subs) -> dict:
    return {s.service_id: owned(db, Service, user.provider_id, s.service_id).name for s in subs}


@router.get("/status", response_model=list[PortalService])
def status(db: DB, user: Portal):
    subs = _subscriptions(db, user)
    if not subs:
        return []
    down = set(db.scalars(select(Incident.service_id).where(
        Incident.provider_id == user.provider_id, Incident.status == "confirmed", _visible(subs))))
    return [PortalService(service_id=i, name=name, status="disrupted" if i in down else "operational")
            for i, name in _service_names(db, user, subs).items()]


@router.get("/incidents", response_model=list[PortalIncident])
def incidents(db: DB, user: Portal):
    subs = _subscriptions(db, user)
    if not subs:
        return []
    names = _service_names(db, user, subs)
    rows = db.scalars(select(Incident).where(
        Incident.provider_id == user.provider_id, Incident.status.in_(("confirmed", "resolved", "evaluated")),
        _visible(subs)).order_by(Incident.started_at.desc()).limit(100))
    return [PortalIncident(id=i.id, service_id=i.service_id, component_id=i.component_id, status=i.status,
                           started_at=i.started_at, ended_at=i.ended_at, source=i.source,
                           summary=alerts.client_summary(i, names[i.service_id])) for i in rows]


@router.get("/alerts", response_model=list[PortalAlert])
def client_alerts(db: DB, user: Portal):
    rows = db.scalars(select(ClientAlert).where(
        ClientAlert.provider_id == user.provider_id, ClientAlert.customer_id == user.customer_id,
        ClientAlert.status != "suppressed").order_by(ClientAlert.created_at.desc()).limit(100))
    return [PortalAlert(id=a.id, incident_id=a.incident_id, kind=a.kind, message=a.payload["message"],
                        created_at=a.created_at) for a in rows]


def _explain(entry: CreditEntry) -> dict:
    if entry.kind == "goodwill":
        return {"note": "Goodwill credit from your provider, beyond your agreement."}
    calculation = entry.snapshot.get("calculation", {})
    keys = ("period", "availability_percent", "uptime_commitment", "eligible_downtime_seconds", "caps_applied")
    return {**{k: calculation[k] for k in keys if k in calculation}, "note": entry.snapshot.get("note")}


@router.get("/credits", response_model=list[PortalCredit])
def credits(db: DB, user: Portal):
    rows = db.scalars(select(CreditEntry).where(
        CreditEntry.provider_id == user.provider_id, CreditEntry.customer_id == user.customer_id,
        CreditEntry.status != "superseded").order_by(CreditEntry.created_at.desc()))
    return [PortalCredit(id=e.id, service_id=e.service_id, currency=e.currency, amount_minor=e.amount_minor,
                         status=e.status, period_start=e.period_start, created_at=e.created_at,
                         applied_at=e.applied_at, explanation=_explain(e), kind=e.kind) for e in rows]


@router.get("/invoices")
def invoices(db: DB, user: Portal) -> dict:
    """Stripe invoices plus the credit settlements behind them."""
    customer = owned(db, Customer, user.provider_id, uuid.UUID(str(user.customer_id)))
    batches = list(db.scalars(select(SettlementBatch).where(
        SettlementBatch.provider_id == user.provider_id, SettlementBatch.customer_id == customer.id,
        SettlementBatch.status == "applied").order_by(SettlementBatch.created_at.desc())))
    found, available = [], False
    if customer.stripe_customer_id:
        try:
            found = settlement.gateway_for(db, user.provider_id).list_invoices(customer.stripe_customer_id)
            available = True
        except Exception:
            found = []
    return {"invoices_available": available, "invoices": found,
            "credits_applied": [{"stripe_invoice_id": b.stripe_invoice_id, "amount_minor": b.amount_minor,
                                 "currency": b.currency, "mechanism": b.mechanism, "applied_at": b.applied_at}
                                for b in batches]}
