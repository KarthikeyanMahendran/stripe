"""Customer view: only the signed-in customer's data."""
import uuid

from fastapi import APIRouter
from sqlalchemy import or_, select

from ..models import CreditEntry, Customer, Incident, SettlementBatch, Service, Subscription
from ..services import settlement
from ..services.common import owned
from .deps import DB, Portal
from .schemas import IncidentOut, PortalCredit, PortalService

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


@router.get("/status", response_model=list[PortalService])
def status(db: DB, user: Portal):
    subs = _subscriptions(db, user)
    if not subs:
        return []
    down = set(db.scalars(select(Incident.service_id).where(
        Incident.provider_id == user.provider_id, Incident.status == "confirmed", _visible(subs))))
    services = {s.service_id: owned(db, Service, user.provider_id, s.service_id) for s in subs}
    return [PortalService(service_id=i, name=s.name, status="disrupted" if i in down else "operational")
            for i, s in services.items()]


@router.get("/incidents", response_model=list[IncidentOut])
def incidents(db: DB, user: Portal):
    subs = _subscriptions(db, user)
    if not subs:
        return []
    return list(db.scalars(select(Incident).where(
        Incident.provider_id == user.provider_id, Incident.status.in_(("confirmed", "resolved", "evaluated")), _visible(subs))
        .order_by(Incident.started_at.desc()).limit(100)))


def _explain(snapshot: dict) -> dict:
    calculation = snapshot.get("calculation", {})
    keys = ("period", "availability_percent", "uptime_commitment", "eligible_downtime_seconds", "caps_applied")
    return {**{k: calculation[k] for k in keys if k in calculation}, "note": snapshot.get("note")}


@router.get("/credits", response_model=list[PortalCredit])
def credits(db: DB, user: Portal):
    rows = db.scalars(select(CreditEntry).where(
        CreditEntry.provider_id == user.provider_id, CreditEntry.customer_id == user.customer_id,
        CreditEntry.status != "superseded").order_by(CreditEntry.created_at.desc()))
    return [PortalCredit(id=e.id, service_id=e.service_id, currency=e.currency, amount_minor=e.amount_minor,
                         status=e.status, period_start=e.period_start, created_at=e.created_at,
                         applied_at=e.applied_at, explanation=_explain(e.snapshot)) for e in rows]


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
