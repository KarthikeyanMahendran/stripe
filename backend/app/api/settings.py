import secrets

from fastapi import APIRouter
from sqlalchemy import select

from ..models import ClientAlert, Customer, Provider
from ..security import encrypt
from ..services import monitoring, reports
from ..services.common import audit, owned
from .deps import DB, Admin, Limit, Staff
from .schemas import AlertWebhookIn, AlertWebhookOut, ClientAlertOut, Id, SettingsIn, SettingsOut

router = APIRouter(prefix="/api")


def _out(provider) -> SettingsOut:
    return SettingsOut(name=provider.name, shadow_mode=provider.shadow_mode, goodwill_budget=provider.goodwill_budget)


@router.get("/settings", response_model=SettingsOut, tags=["settings"])
def get_settings(db: DB, user: Staff):
    return _out(db.get(Provider, user.provider_id))


@router.put("/settings", response_model=SettingsOut, tags=["settings"])
def update_settings(body: SettingsIn, db: DB, user: Admin):
    """Shadow mode blocks settlement and sends no client alerts. Budget is per currency per month."""
    provider = db.scalar(select(Provider).where(Provider.id == user.provider_id).with_for_update())
    before = {"shadow_mode": provider.shadow_mode, "goodwill_budget": provider.goodwill_budget}
    if body.shadow_mode is not None:
        provider.shadow_mode = body.shadow_mode
    if body.goodwill_budget is not None:
        provider.goodwill_budget = dict(body.goodwill_budget)
    audit(db, provider.id, user.id, "settings.updated", provider,
          {"before": before, "after": {"shadow_mode": provider.shadow_mode, "goodwill_budget": provider.goodwill_budget}})
    db.commit()
    return _out(provider)


@router.put("/customers/{customer_id}/alert-webhook", response_model=AlertWebhookOut, tags=["customers"])
def set_alert_webhook(customer_id: Id, body: AlertWebhookIn, db: DB, user: Admin):
    """Sets or clears where a client's alerts go. A new signing secret is returned once."""
    customer = owned(db, Customer, user.provider_id, customer_id, lock=True)
    secret = None
    if body.url:
        monitoring.check_target(body.url)
        secret = f"bbwh_{secrets.token_urlsafe(32)}"
        customer.alert_webhook_url, customer.alert_secret_encrypted = body.url, encrypt(secret)
    else:
        customer.alert_webhook_url = customer.alert_secret_encrypted = None
    audit(db, user.provider_id, user.id, "customer.alert_webhook", customer, {"url": customer.alert_webhook_url})
    db.commit()
    return AlertWebhookOut(url=customer.alert_webhook_url, signing_secret=secret)


@router.get("/alerts", response_model=list[ClientAlertOut], tags=["alerts"])
def list_alerts(db: DB, user: Staff, incident_id: Id | None = None, customer_id: Id | None = None,
                limit: Limit = 100):
    query = select(ClientAlert).where(ClientAlert.provider_id == user.provider_id)
    if incident_id:
        query = query.where(ClientAlert.incident_id == incident_id)
    if customer_id:
        query = query.where(ClientAlert.customer_id == customer_id)
    return list(db.scalars(query.order_by(ClientAlert.created_at.desc()).limit(limit)))


@router.get("/reports/summary", tags=["reports"])
def report_summary(db: DB, user: Staff, months: int = 6) -> dict:
    """Founder view: cost of downtime by month, uptime vs SLA, clients hurt most, decisions waiting."""
    return reports.summary(db, user.provider_id, max(1, min(months, 24)))
