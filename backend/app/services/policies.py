"""Marketplace events in, balanced adjustments out. Nothing here moves money."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..engine.policy import PolicyTerms, evaluate
from ..errors import DomainError, conflict, invalid
from ..models import Adjustment, AdjustmentLeg, Approval, MarketplaceEvent, Policy, PolicyVersion, User, now
from .common import audit, owned


def add_version(db: Session, policy: Policy, terms: PolicyTerms, effective_from, actor_id) -> PolicyVersion:
    owned(db, Policy, policy.provider_id, policy.id, lock=True)
    latest = db.scalar(select(func.max(PolicyVersion.version)).where(PolicyVersion.policy_id == policy.id)) or 0
    version = PolicyVersion(provider_id=policy.provider_id, policy_id=policy.id, version=latest + 1,
                            terms=terms.model_dump(mode="json"), effective_from=effective_from)
    db.add(version)
    db.flush()
    audit(db, policy.provider_id, actor_id, "policy_version.created", version, {"terms": version.terms})
    return version


def decide_version(db: Session, provider_id, version_id, actor_id, approve: bool, note: str) -> PolicyVersion:
    version = owned(db, PolicyVersion, provider_id, version_id, lock=True)
    if version.status != "draft":
        raise conflict("not_draft", f"version is already {version.status}")
    owned(db, Policy, provider_id, version.policy_id, lock=True)
    if approve:
        previous = db.scalar(select(func.max(PolicyVersion.effective_from)).where(
            PolicyVersion.policy_id == version.policy_id, PolicyVersion.status == "approved"))
        if previous and version.effective_from <= previous:
            raise conflict("effective_from", f"must be later than the approved version effective {previous}")
        decided = db.scalar(select(func.max(MarketplaceEvent.occurred_at)).join(
            Adjustment, Adjustment.event_id == MarketplaceEvent.id).where(
            MarketplaceEvent.policy_id == version.policy_id, Adjustment.policy_version_id.is_not(None)))
        if decided and version.effective_from <= decided:
            raise conflict("events_already_evaluated", f"events up to {decided} were evaluated under earlier terms")
    version.status = "approved" if approve else "rejected"
    version.approved_by, version.approved_at = actor_id, now()
    db.add(Approval(provider_id=provider_id, subject_type="policy_version", subject_id=version.id,
                    decision=version.status, actor_user_id=actor_id, note=note))
    audit(db, provider_id, actor_id, f"policy_version.{version.status}", version, {"note": note})
    return version


def _version_at(db, event) -> PolicyVersion | None:
    return db.scalar(select(PolicyVersion).where(
        PolicyVersion.policy_id == event.policy_id, PolicyVersion.status == "approved",
        PolicyVersion.effective_from <= event.occurred_at).order_by(PolicyVersion.effective_from.desc()).limit(1))


def _apply(db, event, adjustment: Adjustment | None, actor_id) -> Adjustment:
    version = _version_at(db, event)
    if version is None:
        latest = db.scalar(select(PolicyVersion.terms).where(PolicyVersion.policy_id == event.policy_id)
                           .order_by(PolicyVersion.version.desc()).limit(1))
        status, currency, legs, kind, rule_id = "needs_review", latest["currency"], [], "no_rule", None
        snapshot = {"explanation": ["No approved policy version was in effect when this happened."],
                    "missing": [], "net": {}, "facts": event.facts}
    else:
        terms = PolicyTerms.model_validate(version.terms)
        decision = evaluate(terms, event.event_type, event.facts, set(event.parties))
        currency, legs, kind, rule_id = terms.currency, decision.legs, decision.status, decision.rule_id
        snapshot = {"explanation": decision.explanation, "missing": decision.missing, "net": decision.net,
                    "facts": event.facts, "policy_version": version.version}
        if kind == "adjust":
            auto = 0 < decision.total_minor <= terms.auto_approve_max_minor
            status = "approved" if auto else "pending_approval"
        else:
            status = {"no_charge": "not_required"}.get(kind, "needs_review")
    if adjustment is None:
        adjustment = Adjustment(provider_id=event.provider_id, event_id=event.id)
        db.add(adjustment)
    adjustment.policy_version_id = version.id if version else None
    adjustment.decision, adjustment.rule_id, adjustment.currency = kind, rule_id, currency
    adjustment.total_minor, adjustment.status, adjustment.snapshot = sum(l["amount_minor"] for l in legs), status, snapshot
    if status == "approved":
        adjustment.decided_at = now()
        snapshot["auto_approved"] = True  # within the limit a person approved with the policy
    db.flush()
    for leg in legs:
        db.add(AdjustmentLeg(provider_id=event.provider_id, adjustment_id=adjustment.id, currency=currency,
                             payer_role=leg["payer"], payer_ref=event.parties.get(leg["payer"]),
                             payee_role=leg["payee"], payee_ref=event.parties.get(leg["payee"]),
                             amount_minor=leg["amount_minor"], label=leg["label"]))
    audit(db, event.provider_id, actor_id, f"adjustment.{status}", adjustment, {"rule_id": rule_id})
    return adjustment


def record_event(db: Session, user: User, body: dict) -> tuple[MarketplaceEvent, Adjustment, bool]:
    """Idempotent on external_id. Returns (event, adjustment, created)."""
    owned(db, Policy, user.provider_id, body["policy_id"])
    existing = db.scalar(select(MarketplaceEvent).where(MarketplaceEvent.provider_id == user.provider_id,
                                                        MarketplaceEvent.external_id == body["external_id"]))
    if existing:
        same = (existing.policy_id, existing.event_type, existing.occurred_at, existing.facts, existing.parties) == (
            body["policy_id"], body["event_type"], body["occurred_at"], body["facts"], body["parties"])
        if not same:
            raise conflict("event_conflict", "this external_id was already sent with different details")
        return existing, db.scalar(select(Adjustment).where(Adjustment.event_id == existing.id)), False
    event = MarketplaceEvent(provider_id=user.provider_id, **body)
    db.add(event)
    db.flush()
    audit(db, user.provider_id, user.id, "marketplace_event.received", event, {"event_type": event.event_type})
    return event, _apply(db, event, None, user.id), True


def add_facts(db: Session, user: User, event_id, facts: dict) -> Adjustment:
    """Supply missing evidence. Facts already given cannot be changed."""
    event = owned(db, MarketplaceEvent, user.provider_id, event_id, lock=True)
    adjustment = db.scalar(select(Adjustment).where(Adjustment.event_id == event.id).with_for_update())
    if adjustment.status != "needs_review":
        raise conflict("not_in_review", f"adjustment is {adjustment.status}")
    changed = [k for k, v in facts.items() if k in event.facts and event.facts[k] != v]
    if changed:
        raise invalid("facts_changed", f"facts already recorded cannot change: {', '.join(changed)}")
    event.facts = {**event.facts, **facts}
    audit(db, user.provider_id, user.id, "marketplace_event.facts_added", event, {"facts": facts})
    return _apply(db, event, adjustment, user.id)


def decide(db: Session, user: User, adjustment_id, approve: bool, note: str) -> Adjustment:
    adjustment = owned(db, Adjustment, user.provider_id, adjustment_id, lock=True)
    wanted = "approved" if approve else "rejected"
    if adjustment.status == wanted:
        return adjustment
    if adjustment.status != "pending_approval":
        raise conflict("not_pending", f"adjustment is {adjustment.status}")
    if adjustment.total_minor > settings().high_value_minor and user.role != "admin":
        raise DomainError(403, "high_value", "this amount needs an admin")
    if not approve and not note.strip():
        raise invalid("note_required", "a rejection needs a reason")
    adjustment.status, adjustment.decided_by, adjustment.decided_at = wanted, user.id, now()
    db.add(Approval(provider_id=user.provider_id, subject_type="adjustment", subject_id=adjustment.id,
                    decision=wanted, actor_user_id=user.id, note=note))
    audit(db, user.provider_id, user.id, f"adjustment.{wanted}", adjustment, {"note": note})
    return adjustment
