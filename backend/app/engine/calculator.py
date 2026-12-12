"""Deterministic period entitlement. Same inputs always give the same result."""
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_CEILING, ROUND_DOWN, ROUND_FLOOR, ROUND_HALF_EVEN, ROUND_HALF_UP, Decimal, localcontext

from .coverage import coverage_intervals, month_bounds
from .intervals import Interval, drop_first, intersect, seconds, subtract, union
from .terms import SlaTerms

ENGINE_VERSION = "1"
ROUNDING = {"half_up": ROUND_HALF_UP, "half_even": ROUND_HALF_EVEN, "down": ROUND_DOWN}


@dataclass(frozen=True)
class Outage:
    id: str
    start: datetime
    end: datetime


@dataclass(frozen=True)
class Planned:
    start: datetime
    end: datetime
    announced_at: datetime


@dataclass(frozen=True)
class Result:
    amount_minor: int
    incident_ids: list[str]
    breakdown: dict


def _clusters(outages: list[Outage], gap: timedelta) -> list[list[Outage]]:
    out: list[list[Outage]] = []
    end = None
    for o in sorted(outages, key=lambda o: (o.start, o.end, o.id)):
        if out and o.start <= end + gap:
            out[-1].append(o)
            end = max(end, o.end)
        else:
            out.append([o])
            end = o.end
    return out


def _cap(value: Decimal, limit, name: str, applied: list[str]) -> Decimal:
    if limit is not None and value > limit:
        applied.append(name)
        return Decimal(limit)
    return value


def calculate(
    terms: SlaTerms,
    year: int,
    month: int,
    outages: list[Outage],
    maintenance: list[Planned],
    monthly_fee_minor: int,
    active: Interval | None = None,
    annual_used_minor: int = 0,
) -> Result:
    with localcontext() as ctx:
        ctx.prec = 34
        return _calculate(terms, year, month, outages, maintenance, monthly_fee_minor, active, annual_used_minor)


def _calculate(terms, year, month, outages, maintenance, fee, active, annual_used):
    period = month_bounds(year, month, terms.timezone)
    window = period
    if active:
        window = (max(period[0], active[0]), min(period[1], active[1]))
    covered = coverage_intervals(terms, window) if window[1] > window[0] else []

    rule = terms.maintenance
    notice = timedelta(hours=rule.min_notice_hours)
    excluded = union([(m.start, m.end) for m in maintenance if rule.excluded and m.announced_at <= m.start - notice])
    denominator = seconds(subtract(covered, excluded) if rule.reduces_denominator else covered)

    incidents, total_down, contributing = [], Decimal(0), []
    # Cluster on unclipped times so month boundaries don't change grace or minimum duration.
    for group in _clusters(outages, timedelta(seconds=terms.merge_gap_seconds)):
        raw = union([(o.start, o.end) for o in group])
        ids = [o.id for o in group]
        entry = {"incident_ids": ids, "raw_seconds": str(seconds(raw)), "eligible_seconds": "0"}
        if not intersect(raw, [window]):
            continue
        if seconds(raw) < terms.min_duration_seconds:
            entry["excluded_reason"] = "below_minimum_duration"
        else:
            after_grace = drop_first(raw, timedelta(seconds=terms.grace_seconds))
            eligible = seconds(subtract(intersect(after_grace, covered), excluded))
            entry["eligible_seconds"] = str(eligible)
            total_down += eligible
            if eligible:
                contributing += ids
        incidents.append(entry)

    availability = Decimal(100)
    if denominator:
        availability = max(Decimal(0), (denominator - total_down) / denominator * 100)

    caps_applied: list[str] = []
    threshold_amount, tier_used = Decimal(0), None
    breached = terms.uptime_commitment is None or availability < terms.uptime_commitment
    if terms.threshold and total_down and breached:
        matching = [t for t in terms.threshold.tiers if availability < t.below]
        if matching:
            tier = min(matching, key=lambda t: t.below)
            tier_used = tier.model_dump(mode="json")
            threshold_amount = Decimal(tier.amount_minor) if tier.percent is None else fee * tier.percent / 100

    minute_amount = Decimal(0)
    if terms.per_minute:
        pm = terms.per_minute
        for entry in incidents:
            minutes = Decimal(entry["eligible_seconds"]) / 60
            if pm.minute_rounding != "exact":
                minutes = minutes.to_integral_value(ROUND_CEILING if pm.minute_rounding == "up" else ROUND_FLOOR)
            if not minutes:
                continue
            if pm.rate_minor is not None:
                value = pm.rate_minor * minutes
            else:
                value = fee * pm.fee_multiplier * (minutes * 60) / denominator
            value = _cap(value, terms.caps.per_incident_minor, "per_incident", caps_applied)
            entry["per_minute_minor"] = str(value)
            minute_amount += value

    if terms.combination == "additive":
        amount = threshold_amount + minute_amount
    elif terms.combination == "greater_of":
        amount = max(threshold_amount, minute_amount)
    else:
        amount = threshold_amount if terms.threshold else minute_amount

    if terms.floor_minor and 0 < amount < terms.floor_minor:
        amount = Decimal(terms.floor_minor)
        caps_applied.append("floor")
    before_caps = amount
    amount = _cap(amount, terms.caps.monthly_minor, "monthly", caps_applied)
    if terms.caps.monthly_fee_percent is not None:
        amount = _cap(amount, fee * terms.caps.monthly_fee_percent / 100, "monthly_fee_percent", caps_applied)
    if terms.caps.annual_minor is not None:
        amount = _cap(amount, max(0, terms.caps.annual_minor - annual_used), "annual", caps_applied)
    rounded = int(amount.quantize(Decimal(1), ROUNDING[terms.rounding]))

    breakdown = {
        "engine_version": ENGINE_VERSION,
        "period": {"year": year, "month": month, "start": window[0].isoformat(), "end": window[1].isoformat()},
        "eligible_period_seconds": str(denominator),
        "eligible_downtime_seconds": str(total_down),
        "availability_percent": str(availability.quantize(Decimal("0.000001"), ROUND_DOWN)),
        "uptime_commitment": None if terms.uptime_commitment is None else str(terms.uptime_commitment),
        "monthly_fee_minor": fee,
        "incidents": incidents,
        "tier": tier_used,
        "threshold_minor": str(threshold_amount),
        "per_minute_minor": str(minute_amount),
        "combination": terms.combination,
        "before_caps_minor": str(before_caps),
        "caps_applied": caps_applied,
        "annual_used_minor": annual_used,
        "total_minor": rounded,
    }
    return Result(rounded, contributing, breakdown)
