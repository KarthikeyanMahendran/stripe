"""Turns resolved incidents into ledger entries. Safe to run any number of times."""
import logging
import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..engine.calculator import Outage, Planned, Result, calculate
from ..engine.coverage import local_to_utc, month_bounds
from ..engine.terms import SlaTerms
from ..errors import DomainError, invalid
from ..models import CreditEntry, CreditIncident, Incident, MaintenanceWindow, SlaRuleVersion, Subscription, now
from . import rules
from .common import audit, notify, owned
from .incidents import transition

DECIDED = ("pending_approval", "approved", "applied", "settlement_failed", "rejected", "expired")
GRANTED = ("pending_approval", "approved", "applied", "settlement_failed", "expired")


log = logging.getLogger("breachback")


@dataclass
class Evaluation:
    status: str  # created | unchanged | period_open | no_rule | preview
    entry: CreditEntry | None = None
    result: Result | None = None
    rule_version: SlaRuleVersion | None = None


def _inputs(db: Session, sub: Subscription, terms: SlaTerms, year: int, month: int, include_open: bool):
    start, end = month_bounds(year, month, terms.timezone)
    pad = timedelta(seconds=terms.merge_gap_seconds)
    statuses = ("resolved", "evaluated") + (("confirmed",) if include_open else ())
    query = select(Incident).where(
        Incident.provider_id == sub.provider_id, Incident.service_id == sub.service_id,
        Incident.status.in_(statuses), Incident.started_at < end + pad,
        or_(Incident.ended_at.is_(None), Incident.ended_at > start - pad))
    incidents = [
        i for i in db.scalars(query.order_by(Incident.started_at, Incident.id))
        if (i.component_id is None or sub.component_id in (None, i.component_id))
        and (i.component_id is None or not terms.components or str(i.component_id) in terms.components)
    ]
    windows = db.scalars(select(MaintenanceWindow).where(
        MaintenanceWindow.provider_id == sub.provider_id, MaintenanceWindow.service_id == sub.service_id,
        MaintenanceWindow.starts_at < end, MaintenanceWindow.ends_at > start))
    return incidents, [Planned(w.starts_at, w.ends_at, w.announced_at) for w in windows]


def _active(sub: Subscription, timezone: str):
    tz = ZoneInfo(timezone)
    last = sub.ends_on or date(9999, 1, 1)
    return local_to_utc(sub.starts_on, "00:00", tz), local_to_utc(last, "24:00", tz)


def evaluate(db: Session, provider_id, subscription_id, year: int, month: int, actor_id=None,
             trigger_id: uuid.UUID | None = None, preview: bool = False) -> Evaluation:
    # The row lock serialises evaluations of one subscription.
    sub = owned(db, Subscription, provider_id, subscription_id, lock=not preview)
    version = rules.resolve(db, sub, year, month)
    if version is None:
        return Evaluation("no_rule")
    terms = SlaTerms.model_validate(version.terms)
    if terms.currency != sub.currency:
        raise invalid("currency_mismatch", "rule currency differs from subscription currency")
    start, end = month_bounds(year, month, terms.timezone)
    if not preview and terms.threshold and end > now():
        return Evaluation("period_open", rule_version=version)

    incidents, maintenance = _inputs(db, sub, terms, year, month, include_open=preview)
    period = date(year, month, 1)
    annual_used = db.scalar(select(func.coalesce(func.sum(CreditEntry.amount_minor), 0)).where(
        CreditEntry.provider_id == provider_id, CreditEntry.subscription_id == sub.id,
        CreditEntry.status.in_(GRANTED), CreditEntry.kind == "sla", CreditEntry.period_start >= date(year, 1, 1),
        CreditEntry.period_start <= date(year, 12, 1), CreditEntry.period_start != period))
    result = calculate(
        terms, year, month, [Outage(str(i.id), i.started_at, i.ended_at or now()) for i in incidents],
        maintenance, sub.monthly_fee_minor, _active(sub, terms.timezone), int(annual_used))
    if preview:
        return Evaluation("preview", result=result, rule_version=version)

    entries = list(db.scalars(select(CreditEntry).where(
        CreditEntry.provider_id == provider_id, CreditEntry.subscription_id == sub.id,
        CreditEntry.period_start == period, CreditEntry.kind == "sla").with_for_update()))

    def recorded():
        # Reversals are excluded so a reversed credit is not issued again.
        return sum(e.amount_minor for e in entries if e.status in DECIDED and e.entry_type != "reversal")

    if result.amount_minor < recorded():
        for entry in entries:
            if entry.status == "pending_approval" and entry.entry_type != "reversal":
                entry.status = "superseded"
                audit(db, provider_id, actor_id, "credit.superseded", entry)
    previous = recorded()
    delta = result.amount_minor - previous
    if delta < 0:
        # Only claw back money still granted, never rejected or reversed amounts.
        reversed_ids = {e.reverses_id for e in entries}
        granted = sum(e.amount_minor for e in entries
                      if e.status in GRANTED and e.entry_type != "reversal" and e.id not in reversed_ids)
        delta = min(0, result.amount_minor - granted)
    if delta == 0:
        return Evaluation("unchanged", result=result, rule_version=version)

    linked = set(db.scalars(select(CreditIncident.incident_id).where(
        CreditIncident.credit_id.in_([e.id for e in entries if e.status in DECIDED]))))
    new_ids = [uuid.UUID(i) for i in result.incident_ids if uuid.UUID(i) not in linked]
    by_id = {i.id: i for i in incidents}
    entry = CreditEntry(
        provider_id=provider_id, customer_id=sub.customer_id, subscription_id=sub.id, service_id=sub.service_id,
        incident_id=trigger_id if trigger_id in new_ids else (new_ids[0] if new_ids else None),
        rule_version_id=version.id, entry_type="credit" if delta > 0 else "adjustment", currency=terms.currency,
        amount_minor=delta, period_start=period, claim_required=terms.claim_required,
        claim_deadline=end + timedelta(days=terms.claim_deadline_days) if terms.claim_deadline_days else None,
        idempotency_key=f"{sub.id}:{period}:{len(entries)}",
        snapshot={
            "calculation": result.breakdown,
            "terms": version.terms,
            "rule_version": version.version,
            "previously_recorded_minor": previous,
            "delta_minor": delta,
            "evidence": [
                {"incident_id": str(i.id), "started_at": i.started_at.isoformat(),
                 "ended_at": i.ended_at.isoformat() if i.ended_at else None, "source": i.source}
                for i in (by_id[uuid.UUID(x)] for x in result.incident_ids)
            ],
        },
    )
    db.add(entry)
    db.flush()
    db.add_all(CreditIncident(provider_id=provider_id, credit_id=entry.id, incident_id=i) for i in new_ids)
    audit(db, provider_id, actor_id, "credit.created", entry, {"amount_minor": delta})
    notify(db, provider_id, "credit_pending", f"Credit of {delta} {terms.currency} minor units awaits approval", sub.customer_id)
    return Evaluation("created", entry, result, version)


def evaluate_incident(db: Session, provider_id, incident_id, actor_id=None) -> list[Evaluation]:
    incident = owned(db, Incident, provider_id, incident_id)
    if incident.status not in ("resolved", "evaluated"):
        return []
    subs = db.scalars(select(Subscription).where(
        Subscription.provider_id == provider_id, Subscription.service_id == incident.service_id).order_by(Subscription.id))
    out, complete = [], True
    for sub in subs:
        if incident.component_id and sub.component_id not in (None, incident.component_id):
            continue
        probe = rules.resolve(db, sub, incident.ended_at.year, incident.ended_at.month)
        tz = ZoneInfo(probe.terms["timezone"] if probe else "UTC")
        month, last = incident.started_at.astimezone(tz).date().replace(day=1), incident.ended_at.astimezone(tz).date()
        while month <= last:
            try:
                evaluation = evaluate(db, provider_id, sub.id, month.year, month.month, actor_id, incident.id)
            except DomainError as error:  # raised before any write
                log.warning("subscription %s not evaluated: %s", sub.id, error.message)
                complete = False
            else:
                out.append(evaluation)
                complete &= evaluation.status not in ("period_open", "no_rule")
            month = (month + timedelta(days=32)).replace(day=1)
    incident = owned(db, Incident, provider_id, incident_id, lock=True)
    if complete and incident.status == "resolved":
        transition(db, incident, "evaluated", "credits calculated", actor_id)
    return out

