"""Events only trigger reconciliation; state is always read back from Stripe."""
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Customer, Integration, WebhookEvent
from . import settlement

log = logging.getLogger("breachback")
RELEVANT = ("invoice.", "credit_note.", "invoiceitem.")


def store(db: Session, provider_id, event: dict) -> tuple[WebhookEvent, bool]:
    """Returns (event, is_new)."""
    existing = db.scalar(select(WebhookEvent).where(
        WebhookEvent.provider_id == provider_id, WebhookEvent.source == "stripe",
        WebhookEvent.external_id == event["id"]))
    if existing:
        return existing, False
    customer = event.get("data", {}).get("object", {}).get("customer")
    row = WebhookEvent(provider_id=provider_id, source="stripe", external_id=event["id"], type=event["type"],
                       payload={"customer": customer if isinstance(customer, str) else None,
                                "object_id": event.get("data", {}).get("object", {}).get("id")})
    db.add(row)
    db.commit()
    return row, True


def process(db: Session, row: WebhookEvent, gateway=None):
    row.attempts += 1
    try:
        if not row.type.startswith(RELEVANT):
            row.status = "ignored"
        else:
            customer_id = None
            if row.payload.get("customer"):
                customer_id = db.scalar(select(Customer.id).where(
                    Customer.provider_id == row.provider_id, Customer.stripe_customer_id == row.payload["customer"]))
                if customer_id is None:
                    row.status = "ignored"
                    db.commit()
                    return
            gateway = gateway or settlement.gateway_for(db, row.provider_id)
            counts = settlement.reconcile(db, row.provider_id, gateway, customer_id)
            row.status = "failed" if counts["errors"] else "processed"
        row.error = None
    except Exception as error:
        db.rollback()
        log.exception("webhook %s failed", row.external_id)
        row.status, row.error = "failed", type(error).__name__
    db.commit()


def retry_failed(db: Session):
    rows = db.scalars(select(WebhookEvent).where(
        WebhookEvent.status.in_(("received", "failed")), WebhookEvent.attempts < 8)).all()
    for row in rows:
        process(db, row)


def integrations(db: Session):
    return db.scalars(select(Integration).where(Integration.kind == "stripe")).all()
