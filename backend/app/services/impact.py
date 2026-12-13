"""Who an incident hurt, and what it costs to make it right."""
from collections import defaultdict
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..errors import DomainError
from ..models import ClientAlert, CreditEntry, CreditIncident, Customer, Incident
from . import alerts, evaluation, rules
from .common import owned


def _linked(db, incident, sub, kind) -> int:
    return int(db.scalar(select(func.coalesce(func.sum(CreditEntry.amount_minor), 0))
                         .join(CreditIncident, CreditIncident.credit_id == CreditEntry.id).where(
        CreditEntry.provider_id == incident.provider_id, CreditIncident.incident_id == incident.id,
        CreditEntry.subscription_id == sub.id, CreditEntry.kind == kind, CreditEntry.status.in_(evaluation.GRANTED))))


def incident_impact(db: Session, provider_id, incident_id) -> dict:
    incident = owned(db, Incident, provider_id, incident_id)
    clients, totals = [], defaultdict(lambda: defaultdict(int))
    for sub in alerts.affected_subscriptions(db, incident):
        customer = owned(db, Customer, provider_id, sub.customer_id)
        version = rules.resolve(db, sub, incident.started_at.year, incident.started_at.month)
        local = incident.started_at.astimezone(ZoneInfo(version.terms["timezone"] if version else "UTC"))
        estimate, estimate_status = None, None
        try:
            result = evaluation.evaluate(db, provider_id, sub.id, local.year, local.month, preview=True)
            estimate = result.result.amount_minor if result.result else None
            estimate_status = result.status
        except DomainError as error:
            estimate_status = error.code
        row = {
            "customer_id": customer.id, "customer_name": customer.name, "subscription_id": sub.id,
            "currency": sub.currency, "monthly_fee_minor": sub.monthly_fee_minor,
            "annual_revenue_minor": sub.monthly_fee_minor * 12,
            "estimated_period_credit_minor": estimate, "estimate_status": estimate_status,
            "credit_recorded_minor": _linked(db, incident, sub, "sla"),
            "goodwill_minor": _linked(db, incident, sub, "goodwill"),
            "alert_status": db.scalar(select(ClientAlert.status).where(
                ClientAlert.provider_id == provider_id, ClientAlert.customer_id == customer.id,
                ClientAlert.incident_id == incident.id).order_by(ClientAlert.created_at.desc()).limit(1)),
        }
        clients.append(row)
        total = totals[sub.currency]
        total["clients"] += 1
        for key in ("annual_revenue_minor", "credit_recorded_minor", "goodwill_minor"):
            total[key] += row[key]
        total["estimated_period_credit_minor"] += estimate or 0
    return {
        "incident_id": incident.id, "status": incident.status, "started_at": incident.started_at,
        "ended_at": incident.ended_at, "clients": clients,
        "totals": [{"currency": currency, **values} for currency, values in sorted(totals.items())],
    }
