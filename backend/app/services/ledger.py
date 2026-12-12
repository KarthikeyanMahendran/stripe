from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..errors import DomainError, conflict, invalid
from ..models import Approval, CreditEntry, CreditIncident, User, now
from .common import audit, owned


def _record(db, entry, user: User, decision: str, note: str):
    db.add(Approval(provider_id=entry.provider_id, subject_type="credit_entry", subject_id=entry.id,
                    decision=decision, actor_user_id=user.id, note=note))
    audit(db, entry.provider_id, user.id, f"credit.{decision}", entry, {"note": note})


def _approve(entry: CreditEntry):
    entry.status = "approved"
    entry.approved_at = now()
    days = entry.snapshot["terms"].get("expiry_days")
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
        entry_type="reversal", reverses_id=entry.id, currency=entry.currency, amount_minor=-entry.amount_minor,
        period_start=entry.period_start, idempotency_key=f"reversal:{entry.id}",
        snapshot={"terms": entry.snapshot["terms"], "reverses": str(entry.id), "note": note},
    )
    _approve(reversal)
    db.add(reversal)
    db.flush()
    if entry.incident_id:
        db.add(CreditIncident(provider_id=entry.provider_id, credit_id=reversal.id, incident_id=entry.incident_id))
    _record(db, reversal, user, "approved", note)
    return reversal
