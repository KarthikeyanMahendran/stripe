"""One summary for a founder in a hurry: cost, uptime, who was hurt, what needs a decision."""
from collections import Counter, defaultdict
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..engine.intervals import intersect, seconds, union
from ..models import (Adjustment, ClientAlert, CreditEntry, Customer, Incident, Service, SettlementBatch, SlaRule,
                      SlaRuleVersion, Subscription, now)
from . import alerts

COST = ("approved", "applied", "settlement_failed")  # committed money, reversals included
DOWN = ("confirmed", "resolved", "evaluated")


def _month(d: date, back: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 - back, 12)
    return date(y, m + 1, 1)


def summary(db: Session, provider_id, months: int = 6) -> dict:
    at = now()
    this_month = at.date().replace(day=1)
    subs = list(db.scalars(select(Subscription).where(Subscription.provider_id == provider_id)))
    fees = Counter()
    for s in subs:
        fees[s.currency] += s.monthly_fee_minor
    currency = fees.most_common(1)[0][0] if fees else "usd"

    def money(*where):
        return db.execute(select(CreditEntry.period_start, CreditEntry.kind, func.sum(CreditEntry.amount_minor))
                          .where(CreditEntry.provider_id == provider_id, CreditEntry.currency == currency, *where)
                          .group_by(CreditEntry.period_start, CreditEntry.kind)).all()

    first = _month(this_month, months - 1)
    cost = defaultdict(lambda: {"sla_minor": 0, "goodwill_minor": 0})
    for period, kind, total in money(CreditEntry.status.in_(COST), CreditEntry.period_start >= first):
        cost[period][f"{kind}_minor"] += int(total)
    monthly = [{"month": m.isoformat(), **cost[m]} for m in (_month(this_month, i) for i in reversed(range(months)))]

    pending = db.execute(select(func.count(), func.coalesce(func.sum(CreditEntry.amount_minor), 0)).where(
        CreditEntry.provider_id == provider_id, CreditEntry.status == "pending_approval")).one()

    # Uptime this month per service, from incidents (UTC month).
    start = datetime.combine(this_month, datetime.min.time(), UTC)
    elapsed = max(1.0, (at - start).total_seconds())
    incidents = list(db.scalars(select(Incident).where(
        Incident.provider_id == provider_id, Incident.status.in_(DOWN), Incident.started_at < at,
        or_(Incident.ended_at.is_(None), Incident.ended_at > start))))
    services = []
    for service in db.scalars(select(Service).where(Service.provider_id == provider_id).order_by(Service.name)):
        spans = union([(i.started_at, i.ended_at or at) for i in incidents if i.service_id == service.id])
        down = float(seconds(intersect(spans, [(start, at)])))
        terms = db.scalar(select(SlaRuleVersion.terms).join(SlaRule, SlaRule.id == SlaRuleVersion.rule_id).where(
            SlaRule.provider_id == provider_id, SlaRule.service_id == service.id, SlaRuleVersion.status == "approved")
            .order_by(SlaRule.customer_id.is_not(None), SlaRuleVersion.effective_from.desc()).limit(1))
        services.append({
            "service_id": service.id, "name": service.name,
            "availability_percent": round(100 * (1 - down / elapsed), 4),
            "downtime_minutes": round(down / 60, 1),
            "commitment_percent": float(terms["uptime_commitment"]) if terms and terms.get("uptime_commitment") else None,
            "open_incident": any(i.service_id == service.id and i.status == "confirmed" for i in incidents),
        })

    # Clients hurt most in the last 90 days.
    since = _month(this_month, 2)
    hurt = defaultdict(lambda: {"sla_minor": 0, "goodwill_minor": 0})
    for customer_id, kind, total in db.execute(
            select(CreditEntry.customer_id, CreditEntry.kind, func.sum(CreditEntry.amount_minor)).where(
                CreditEntry.provider_id == provider_id, CreditEntry.currency == currency,
                CreditEntry.status.in_(COST + ("pending_approval",)), CreditEntry.period_start >= since)
            .group_by(CreditEntry.customer_id, CreditEntry.kind)):
        hurt[customer_id][f"{kind}_minor"] += int(total)
    revenue = Counter()
    for s in subs:
        if s.currency == currency:
            revenue[s.customer_id] += s.monthly_fee_minor * 12
    names = {c.id: c.name for c in db.scalars(select(Customer).where(Customer.provider_id == provider_id))}
    clients = sorted(({"customer_id": cid, "name": names.get(cid, "?"), **v, "annual_revenue_minor": revenue[cid]}
                      for cid, v in hurt.items() if v["sla_minor"] + v["goodwill_minor"] > 0),
                     key=lambda c: -(c["sla_minor"] + c["goodwill_minor"]))[:8]

    # This month's headline.
    affected = {s.customer_id for i in incidents for s in alerts.affected_subscriptions(db, i) if s.currency == currency}
    def total(m):
        row = next((r for r in monthly if r["month"] == m.isoformat()), None)
        return row["sla_minor"] + row["goodwill_minor"] if row else 0

    attention = {
        "credits_pending": int(pending[0]), "credits_pending_minor": int(pending[1]),
        "adjustments_needing_review": db.scalar(select(func.count()).select_from(Adjustment).where(
            Adjustment.provider_id == provider_id, Adjustment.status == "needs_review")),
        "adjustments_pending": db.scalar(select(func.count()).select_from(Adjustment).where(
            Adjustment.provider_id == provider_id, Adjustment.status == "pending_approval")),
        "alerts_failed": db.scalar(select(func.count()).select_from(ClientAlert).where(
            ClientAlert.provider_id == provider_id, ClientAlert.status == "failed")),
        "settlements_failed": db.scalar(select(func.count()).select_from(SettlementBatch).where(
            SettlementBatch.provider_id == provider_id, SettlementBatch.status == "failed")),
        "open_incidents": sum(1 for i in incidents if i.status == "confirmed"),
    }
    return {
        "currency": currency, "generated_at": at,
        "headline": {
            "cost_this_month_minor": total(this_month), "cost_last_month_minor": total(_month(this_month, 1)),
            "clients_affected_this_month": len(affected),
            "revenue_at_risk_minor": sum(revenue[c] for c in affected),
            "monthly_revenue_minor": fees[currency],
        },
        "monthly": monthly, "services": services, "clients": clients, "attention": attention,
    }
