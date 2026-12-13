"""Aggregates approved credits and applies them to Stripe."""
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import conflict
from ..models import CreditEntry, Customer, Integration, Provider, SettlementBatch, Subscription, now
from ..security import decrypt
from .common import audit, notify, owned
from .stripe_gateway import Permanent, StripeGateway, Transient


def gateway_for(db: Session, provider_id) -> StripeGateway:
    integration = db.scalar(select(Integration).where(Integration.provider_id == provider_id, Integration.kind == "stripe"))
    if integration is None:
        raise conflict("stripe_not_connected", "connect Stripe first")
    return StripeGateway(decrypt(integration.secret_encrypted))


def settle(db: Session, provider_id, gateway, actor_id=None, customer_id=None):
    """Returns (batches, skipped). Commits before calling Stripe."""
    if db.get(Provider, provider_id).shadow_mode:
        raise conflict("shadow_mode", "shadow mode is on: no money moves until it is turned off")
    query = select(CreditEntry).where(
        CreditEntry.provider_id == provider_id, CreditEntry.batch_id.is_(None),
        CreditEntry.status.in_(("approved", "settlement_failed")))
    if customer_id:
        query = query.where(CreditEntry.customer_id == customer_id)
    entries = db.scalars(query.order_by(CreditEntry.created_at).with_for_update(skip_locked=True)).all()

    groups, skipped = defaultdict(list), []
    for entry in entries:
        if entry.expires_at and entry.expires_at <= now():
            entry.status = "expired"
            audit(db, provider_id, actor_id, "credit.expired", entry)
        elif entry.snapshot.get("terms", {}).get("remedy", "invoice_credit") != "invoice_credit":
            skipped.append({"credit_id": str(entry.id), "reason": "remedy_is_manual"})
        else:
            sub = owned(db, Subscription, provider_id, entry.subscription_id)
            groups[(entry.customer_id, entry.currency, sub.stripe_subscription_id, entry.kind)].append(entry)

    batches = []
    # SLA and goodwill settle separately, so each is labelled on the invoice.
    for (cust_id, currency, stripe_sub, _kind), group in groups.items():
        customer = owned(db, Customer, provider_id, cust_id)
        total = sum(e.amount_minor for e in group)
        reason = None
        if total <= 0:
            reason = "nothing_owed_after_adjustments"
        elif not customer.stripe_customer_id:
            reason = "customer_has_no_stripe_id"
        if reason is None:
            try:
                target = gateway.find_target(customer.stripe_customer_id, currency, stripe_sub, total)
            except (Transient, Permanent) as error:
                reason = f"stripe_unavailable: {error}"
        if reason:
            skipped.append({"customer_id": str(cust_id), "currency": currency, "reason": reason})
            continue
        batch = SettlementBatch(provider_id=provider_id, customer_id=cust_id, currency=currency, amount_minor=total,
                                mechanism=target.mechanism, stripe_invoice_id=target.invoice_id,
                                stripe_subscription_id=stripe_sub)
        db.add(batch)
        db.flush()
        for entry in group:
            entry.batch_id = batch.id
        audit(db, provider_id, actor_id, "settlement.created", batch, {"amount_minor": total, "entries": len(group)})
        batches.append(batch)
    db.commit()
    for batch in batches:
        execute(db, provider_id, batch.id, gateway, actor_id)
    return [owned(db, SettlementBatch, provider_id, b.id) for b in batches], skipped


def _entries(db, batch):
    return db.scalars(select(CreditEntry).where(
        CreditEntry.provider_id == batch.provider_id, CreditEntry.batch_id == batch.id).with_for_update()).all()


def _release(db, batch, status: str, error: str):
    batch.status, batch.error = status, error
    for entry in _entries(db, batch):
        entry.status, entry.batch_id, entry.applied_at = "settlement_failed", None, None
    audit(db, batch.provider_id, None, f"settlement.{status}", batch, {"error": error})
    notify(db, batch.provider_id, "settlement_failed", f"Settlement {status}: {error}")


def execute(db: Session, provider_id, batch_id, gateway, actor_id=None):
    batch = owned(db, SettlementBatch, provider_id, batch_id, lock=True)
    if batch.status != "processing":
        db.commit()
        return batch
    customer = owned(db, Customer, provider_id, batch.customer_id)
    entries = _entries(db, batch)
    label = "Goodwill credit" if {e.kind for e in entries} == {"goodwill"} else "SLA service credit"
    description = f"{label} ({len(entries)} item{'s' if len(entries) != 1 else ''})"
    batch.attempts += 1
    try:
        object_id = gateway.find_existing(batch, customer.stripe_customer_id)
        if object_id is None:
            object_id = gateway.create(batch, customer.stripe_customer_id, description, f"breachback-batch-{batch.id}")
    except Transient as error:
        batch.error = str(error)  # stays processing; the worker retries
    except Permanent as error:
        _release(db, batch, "failed", str(error))
    else:
        batch.stripe_object_id, batch.status, batch.error, batch.applied_at = object_id, "applied", None, now()
        for entry in entries:
            entry.status, entry.applied_at = "applied", batch.applied_at
        audit(db, provider_id, actor_id, "settlement.applied", batch, {"stripe_object_id": object_id})
    db.commit()
    return batch


def reconcile(db: Session, provider_id, gateway, customer_id=None) -> dict:
    query = select(SettlementBatch).where(SettlementBatch.provider_id == provider_id,
                                          SettlementBatch.status.in_(("processing", "applied")))
    if customer_id:
        query = query.where(SettlementBatch.customer_id == customer_id)
    counts = {"retried": 0, "voided": 0, "updated": 0, "errors": 0}
    for batch in db.scalars(query).all():
        if batch.status == "processing":
            execute(db, provider_id, batch.id, gateway)
            counts["retried"] += 1
            continue
        try:
            in_force, invoice_id = gateway.state(batch)
        except (Transient, Permanent):
            counts["errors"] += 1
            continue
        batch = owned(db, SettlementBatch, provider_id, batch.id, lock=True)
        if not in_force:
            _release(db, batch, "voided", "removed or voided in Stripe")
            counts["voided"] += 1
        elif invoice_id != batch.stripe_invoice_id:
            batch.stripe_invoice_id = invoice_id
            counts["updated"] += 1
        db.commit()
    return counts
