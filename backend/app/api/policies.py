from datetime import datetime

from fastapi import APIRouter
from pydantic import AwareDatetime, Field
from sqlalchemy import select

from ..engine.policy import PolicyTerms, evaluate
from ..models import Adjustment, AdjustmentLeg, MarketplaceEvent, Policy, PolicyVersion
from ..services import policies
from ..errors import conflict
from ..services.common import audit, owned
from .deps import DB, Admin, Finance, Limit, Staff
from .schemas import Decision, Id, In, Note, Out

router = APIRouter(prefix="/api", tags=["marketplace"])
FactValue = int | bool | str


class PolicyIn(In):
    name: str = Field(min_length=1, max_length=200)
    terms: PolicyTerms
    effective_from: AwareDatetime


class PolicyVersionIn(In):
    terms: PolicyTerms
    effective_from: AwareDatetime


class PolicyVersionOut(Out):
    id: Id
    version: int
    status: str
    effective_from: datetime
    terms: dict
    approved_by: Id | None
    approved_at: datetime | None


class PolicyOut(Out):
    id: Id
    name: str
    versions: list[PolicyVersionOut]


class SimulateIn(In):
    terms: PolicyTerms
    event_type: str = Field(max_length=64)
    facts: dict[str, FactValue] = Field(max_length=100)
    parties: list[str] = Field(["rider", "driver"], max_length=10)


class EventIn(In):
    policy_id: Id
    external_id: str = Field(min_length=1, max_length=200)
    event_type: str = Field(pattern=r"^[a-z0-9_]{1,64}$")
    occurred_at: AwareDatetime
    facts: dict[str, FactValue] = Field(max_length=100)
    parties: dict[str, str] = Field(max_length=10)  # role: the platform's own id
    evidence: list[dict] = Field([], max_length=50)


class FactsIn(In):
    facts: dict[str, FactValue] = Field(min_length=1, max_length=100)


class LegOut(Out):
    payer_role: str
    payer_ref: str | None
    payee_role: str
    payee_ref: str | None
    amount_minor: int
    currency: str
    label: str


class AdjustmentOut(Out):
    id: Id
    event_id: Id
    policy_version_id: Id | None
    decision: str
    rule_id: str | None
    currency: str
    total_minor: int
    status: str
    snapshot: dict
    decided_by: Id | None
    decided_at: datetime | None
    created_at: datetime
    legs: list[LegOut] = []


class EventOut(Out):
    id: Id
    policy_id: Id
    external_id: str
    event_type: str
    occurred_at: datetime
    facts: dict
    parties: dict
    evidence: list
    created_at: datetime
    adjustment: AdjustmentOut | None = None


def _policy_out(db, policy) -> PolicyOut:
    versions = db.scalars(select(PolicyVersion).where(PolicyVersion.provider_id == policy.provider_id,
                                                      PolicyVersion.policy_id == policy.id).order_by(PolicyVersion.version))
    return PolicyOut(id=policy.id, name=policy.name, versions=[PolicyVersionOut.model_validate(v) for v in versions])


def _adjustment_out(db, adjustment) -> AdjustmentOut:
    legs = db.scalars(select(AdjustmentLeg).where(AdjustmentLeg.provider_id == adjustment.provider_id,
                                                  AdjustmentLeg.adjustment_id == adjustment.id).order_by(AdjustmentLeg.created_at))
    out = AdjustmentOut.model_validate(adjustment)
    out.legs = [LegOut.model_validate(l) for l in legs]
    return out


def _event_out(db, event, adjustment) -> EventOut:
    out = EventOut.model_validate(event)
    out.adjustment = _adjustment_out(db, adjustment) if adjustment else None
    return out


@router.post("/policies/simulate")
def simulate(body: SimulateIn) -> dict:
    """Try a policy on one event. No sign-in; nothing stored."""
    d = evaluate(body.terms, body.event_type, body.facts, set(body.parties))
    return {"decision": d.status, "rule_id": d.rule_id, "legs": d.legs, "net": d.net,
            "total_minor": d.total_minor, "missing": d.missing, "explanation": d.explanation}


@router.post("/policies", response_model=PolicyOut, status_code=201)
def create_policy(body: PolicyIn, db: DB, user: Admin):
    if db.scalar(select(Policy.id).where(Policy.provider_id == user.provider_id, Policy.name == body.name)):
        raise conflict("policy_exists", "a policy with this name exists; add a version to it")
    policy = Policy(provider_id=user.provider_id, name=body.name)
    db.add(policy)
    db.flush()
    audit(db, user.provider_id, user.id, "policy.created", policy)
    policies.add_version(db, policy, body.terms, body.effective_from, user.id)
    db.commit()
    return _policy_out(db, policy)


@router.get("/policies", response_model=list[PolicyOut])
def list_policies(db: DB, user: Staff):
    rows = db.scalars(select(Policy).where(Policy.provider_id == user.provider_id).order_by(Policy.name))
    return [_policy_out(db, p) for p in rows]


@router.post("/policies/{policy_id}/versions", response_model=PolicyVersionOut, status_code=201)
def create_policy_version(policy_id: Id, body: PolicyVersionIn, db: DB, user: Admin):
    version = policies.add_version(db, owned(db, Policy, user.provider_id, policy_id), body.terms,
                                   body.effective_from, user.id)
    db.commit()
    return version


@router.post("/policies/{policy_id}/approve", response_model=PolicyVersionOut)
def approve_policy(policy_id: Id, body: Decision, db: DB, user: Admin):
    """Approves or rejects a draft; the latest draft unless version_id is given."""
    owned(db, Policy, user.provider_id, policy_id)
    query = select(PolicyVersion.id).where(PolicyVersion.provider_id == user.provider_id,
                                           PolicyVersion.policy_id == policy_id)
    query = query.where(PolicyVersion.id == body.version_id) if body.version_id else query.where(
        PolicyVersion.status == "draft").order_by(PolicyVersion.version.desc())
    version_id = db.scalar(query.limit(1))
    if version_id is None:
        raise conflict("no_draft", "there is no draft version to decide")
    version = policies.decide_version(db, user.provider_id, version_id, user.id, body.decision == "approve", body.note)
    db.commit()
    return version


@router.post("/events", response_model=EventOut, status_code=201)
def record_event(body: EventIn, db: DB, user: Admin):
    """Idempotent on external_id: a repeat returns the original; different details give 409."""
    event, adjustment, _ = policies.record_event(db, user, body.model_dump())
    db.commit()
    return _event_out(db, event, adjustment)


@router.get("/events", response_model=list[EventOut])
def list_events(db: DB, user: Staff, limit: Limit = 100):
    rows = list(db.scalars(select(MarketplaceEvent).where(MarketplaceEvent.provider_id == user.provider_id)
                           .order_by(MarketplaceEvent.occurred_at.desc()).limit(limit)))
    found = {a.event_id: a for a in db.scalars(select(Adjustment).where(Adjustment.event_id.in_([e.id for e in rows])))}
    return [_event_out(db, e, found.get(e.id)) for e in rows]


@router.post("/events/{event_id}/facts", response_model=AdjustmentOut)
def add_facts(event_id: Id, body: FactsIn, db: DB, user: Admin):
    adjustment = policies.add_facts(db, user, event_id, body.facts)
    db.commit()
    return _adjustment_out(db, adjustment)


@router.get("/adjustments", response_model=list[AdjustmentOut])
def list_adjustments(db: DB, user: Staff, status: str | None = None, limit: Limit = 100):
    query = select(Adjustment).where(Adjustment.provider_id == user.provider_id)
    if status:
        query = query.where(Adjustment.status == status)
    return [_adjustment_out(db, a) for a in db.scalars(query.order_by(Adjustment.created_at.desc()).limit(limit))]


@router.get("/adjustments/{adjustment_id}", response_model=AdjustmentOut)
def get_adjustment(adjustment_id: Id, db: DB, user: Staff):
    return _adjustment_out(db, owned(db, Adjustment, user.provider_id, adjustment_id))


@router.post("/adjustments/{adjustment_id}/approve", response_model=AdjustmentOut)
def approve_adjustment(adjustment_id: Id, body: Note, db: DB, user: Finance):
    adjustment = policies.decide(db, user, adjustment_id, True, body.note)
    db.commit()
    return _adjustment_out(db, adjustment)


@router.post("/adjustments/{adjustment_id}/reject", response_model=AdjustmentOut)
def reject_adjustment(adjustment_id: Id, body: Note, db: DB, user: Finance):
    adjustment = policies.decide(db, user, adjustment_id, False, body.note)
    db.commit()
    return _adjustment_out(db, adjustment)
