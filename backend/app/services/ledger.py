import uuid
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..errors import DomainError, conflict, invalid
from ..models import Approval, CreditEntry, CreditIncident, Incident, Provider, Subscription, User, now
from .common import audit, notify, owned
from .evaluation import GRANTED


def _record(db, entry, user: User, decision: str, note: str):
    db.add(Approval(provider_id=entry.provider_id, subject_type="credit_entry", subject_id=entry.id,
                    decision=decision, actor_user_id=user.id, note=note))
    audit(db, entry.provider_id, user.id, f"credit.{decision}", entry, {"note": note})


def _approve(entry: CreditEntry):
    entry.status = "approved"
    entry.approved_at = now()
    days = entry.snapshot.get("terms", {}).get("expiry_days")
    if days and entry.amount_minor > 0:
        entry.expires_at = entry.approved_at + timedelta(days=days)


def decide(db: Session, user: User, credit_id, approve: bool, note: str = "") -> CreditEntry:
    entry = owned(db, CreditEntry, user.provider_id, credit_id, lock=True)
    wanted = "approved" if approve else "rejected"
    if entry.status == wanted:
        return entry  # repeat of the same decision
    if entry.status != "pending_approval":
        raise conflict("not_pending", f"credit is {entry.status}")
    if abs(entry.amount_minor) > settings().high_value_minor and user.role != "admin":
        raise DomainError(403, "high_value", "this amount needs an admin")
    if approve and entry.claim_required and not entry.claimed_at:
        raise conflict("claim_required", "record the customer's claim first")
    if approve:
        _approve(entry)
    else:
        if not note.strip():
            raise invalid("note_required", "a rejection needs a reason")
        entry.status = "rejected"
    _record(db, entry, user, wanted, note)
    return entry


def record_claim(db: Session, user: User, credit_id) -> CreditEntry:
    entry = owned(db, CreditEntry, user.provider_id, credit_id, lock=True)
    if not entry.claim_required or entry.status != "pending_approval":
        raise conflict("no_claim_expected", "this credit is not waiting for a claim")
    if entry.claim_deadline and now() > entry.claim_deadline:
        raise conflict("claim_deadline_passed", "the claim window has closed")
    entry.claimed_at = now()
    audit(db, user.provider_id, user.id, "credit.claimed", entry)
    return entry


def reverse(db: Session, user: User, credit_id, note: str) -> CreditEntry:
    entry = owned(db, CreditEntry, user.provider_id, credit_id, lock=True)
    if entry.status not in ("approved", "applied") or entry.entry_type == "reversal":
        raise conflict("not_reversible", "only approved or applied credits can be reversed")
    if entry.status == "approved" and entry.batch_id:
        raise conflict("settling", "settlement is in progress; reverse after it finishes")
    if db.scalar(select(CreditEntry.id).where(CreditEntry.reverses_id == entry.id)):
        raise conflict("already_reversed", "this credit already has a reversal")
    if not note.strip():
        raise invalid("note_required", "a reversal needs a reason")
    reversal = CreditEntry(
        provider_id=entry.provider_id, customer_id=entry.customer_id, subscription_id=entry.subscription_id,
        service_id=entry.service_id, incident_id=entry.incident_id, rule_version_id=entry.rule_version_id,
        kind=entry.kind, entry_type="reversal", reverses_id=entry.id, currency=entry.currency, amount_minor=-entry.amount_minor,
        period_start=entry.period_start, idempotency_key=f"reversal:{entry.id}",
        snapshot={"terms": entry.snapshot.get("terms", {}), "kind": entry.kind, "reverses": str(entry.id), "note": note},
    )
    _approve(reversal)
    db.add(reversal)
    db.flush()
    if entry.incident_id:
        db.add(CreditIncident(provider_id=entry.provider_id, credit_id=reversal.id, incident_id=entry.incident_id))
    _record(db, reversal, user, "approved", note)
    return reversal


def create_goodwill(db: Session, user: User, subscription_id, amount_minor: int, note: str,
                    incident_id=None, idempotency_key: str | None = None) -> CreditEntry:
    """Optional extra beyond the contract, within the provider's monthly budget. Still needs approval."""
    provider = db.scalar(select(Provider).where(Provider.id == user.provider_id).with_for_update())
    sub = owned(db, Subscription, provider.id, subscription_id)
    key = f"goodwill:{idempotency_key or uuid.uuid4()}"
    existing = db.scalar(select(CreditEntry).where(CreditEntry.provider_id == provider.id,
                                                   CreditEntry.idempotency_key == key))
    if existing:
        return existing
    if incident_id and owned(db, Incident, provider.id, incident_id).service_id != sub.service_id:
        raise invalid("incident", "incident is for another service")
    budget = provider.goodwill_budget.get(sub.currency, 0)
    if not budget:
        raise conflict("no_goodwill_budget", f"set a monthly goodwill budget for {sub.currency} first")
    month = now().date().replace(day=1)
    used = db.scalar(select(func.coalesce(func.sum(CreditEntry.amount_minor), 0)).where(
        CreditEntry.provider_id == provider.id, CreditEntry.kind == "goodwill", CreditEntry.currency == sub.currency,
        CreditEntry.period_start == month, CreditEntry.status.in_(GRANTED)))
    if used + amount_minor > budget:
        raise conflict("goodwill_budget_exceeded", f"{max(0, budget - used)} {sub.currency} minor units left this month")
    entry = CreditEntry(
        provider_id=provider.id, customer_id=sub.customer_id, subscription_id=sub.id, service_id=sub.service_id,
        incident_id=incident_id, rule_version_id=None, kind="goodwill", entry_type="credit", currency=sub.currency,
        amount_minor=amount_minor, period_start=month, idempotency_key=key,
        snapshot={"kind": "goodwill", "note": note, "budget_minor": budget, "budget_used_before_minor": int(used)},
    )
    db.add(entry)
    db.flush()
    if incident_id:
        db.add(CreditIncident(provider_id=provider.id, credit_id=entry.id, incident_id=incident_id))
    audit(db, provider.id, user.id, "goodwill.created", entry, {"amount_minor": amount_minor, "note": note})
    notify(db, provider.id, "goodwill_pending", f"Goodwill of {amount_minor} {sub.currency} minor units awaits approval",
           sub.customer_id)
    return entry
