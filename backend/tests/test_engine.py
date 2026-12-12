from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.engine.calculator import Outage, Planned, calculate
from app.engine.coverage import coverage_intervals, month_bounds
from app.engine.intervals import seconds
from app.engine.terms import SlaTerms

# Figures here are fixtures only.
FEE = 100_000
TIERS = {"tiers": [{"below": "99.9", "percent": 10}, {"below": "99", "percent": 25}]}
WEEKDAYS = {"mode": "schedule", "weekly": {d: [{"start": "09:00", "end": "17:00"}] for d in ("mon", "tue", "wed", "thu", "fri")}}


def terms(**kw):
    base = {"currency": "usd", "timezone": "UTC", "uptime_commitment": "99.9", "threshold": TIERS}
    base.update(kw)
    return SlaTerms.model_validate({k: v for k, v in base.items() if v is not None})


def per_minute(**kw):
    return terms(threshold=None, per_minute={"rate_minor": "10"}, **kw)


def at(day, hour=0, minute=0, second=0, month=6):
    return datetime(2026, month, day, hour, minute, second, tzinfo=UTC)


def outage(start, minutes, id="a"):
    return Outage(id, start, start + timedelta(minutes=minutes))


def run(t, outages, maintenance=(), month=6, year=2026, **kw):
    return calculate(t, year, month, list(outages), list(maintenance), FEE, **kw)


@pytest.mark.parametrize("minutes,expected", [(0, 0), (43, 0), (44, 10_000), (433, 25_000)])
def test_threshold_tiers(minutes, expected):
    # June has 43200 minutes; 99.9% allows 43.2 and 99% allows 432.
    result = run(terms(), [outage(at(3), minutes)] if minutes else [])
    assert result.amount_minor == expected


def test_exactly_on_threshold_is_not_a_breach():
    assert run(terms(), [outage(at(3), Decimal("43.2").__float__())]).amount_minor == 0


def test_per_minute_and_rounding():
    t = per_minute()
    assert run(t, [Outage("a", at(3), at(3, 0, 1, 33))]).amount_minor == 16  # 15.5 half up
    down = per_minute(rounding="down")
    assert run(down, [Outage("a", at(3), at(3, 0, 1, 33))]).amount_minor == 15
    up = terms(threshold=None, per_minute={"rate_minor": "10", "minute_rounding": "up"})
    assert run(up, [Outage("a", at(3), at(3, 0, 1, 1))]).amount_minor == 20


def test_fee_multiplier():
    t = terms(threshold=None, per_minute={"fee_multiplier": "10"})
    assert run(t, [outage(at(3), 432)]).amount_minor == 10_000  # 1% of month x 10


def test_business_hours_across_weekend():
    t = per_minute(coverage=WEEKDAYS)
    # Fri 16:00 to Mon 10:00 covers one hour each side.
    result = run(t, [Outage("a", at(5, 16), at(8, 10))])
    assert result.breakdown["eligible_downtime_seconds"] == "7200"


def test_holidays_are_excluded():
    t = per_minute(coverage={**WEEKDAYS, "holidays": [date(2026, 6, 8)]})
    assert run(t, [Outage("a", at(8, 9), at(8, 17))]).amount_minor == 0


@pytest.mark.parametrize("month,hours", [(3, 743), (11, 721)])
def test_dst_month_length(month, hours):
    t = terms(timezone="America/New_York")
    assert seconds(coverage_intervals(t, month_bounds(2026, month, t.timezone))) == hours * 3600


def test_dst_shifts_business_hours_in_utc():
    t = per_minute(timezone="America/New_York", coverage=WEEKDAYS)
    # 13:00 UTC is 08:00 EST before the change and 09:00 EDT after it.
    before = run(t, [outage(at(6, 13, month=3), 30)], month=3)
    after = run(t, [outage(at(9, 13, month=3), 30)], month=3)
    assert (before.amount_minor, after.amount_minor) == (0, 300)


def test_maintenance_needs_notice():
    t = per_minute(maintenance={"excluded": True, "min_notice_hours": 48})
    down = [outage(at(10), 60)]
    assert run(t, down, [Planned(at(10), at(10, 0, 30), at(1))]).amount_minor == 300
    assert run(t, down, [Planned(at(10), at(10, 0, 30), at(9))]).amount_minor == 600


def test_maintenance_can_reduce_denominator():
    t = terms(maintenance={"excluded": True, "reduces_denominator": True})
    result = run(t, [], [Planned(at(10), at(11), at(1))])
    assert result.breakdown["eligible_period_seconds"] == str(29 * 86400)


def test_minimum_duration_and_grace():
    t = per_minute(min_duration_seconds=300, grace_seconds=120)
    assert run(t, [outage(at(3), 4)]).amount_minor == 0
    assert run(t, [outage(at(3), 10)]).amount_minor == 80


def test_merge_gap_counts_as_one_incident_without_billing_the_gap():
    t = per_minute(min_duration_seconds=300, merge_gap_seconds=600)
    result = run(t, [outage(at(3), 3, "a"), outage(at(3, 0, 8), 3, "b")])
    assert result.amount_minor == 60
    assert len(result.breakdown["incidents"]) == 1


def test_overlaps_are_not_double_counted():
    result = run(per_minute(), [outage(at(3), 30, "a"), outage(at(3, 0, 10), 30, "b"), outage(at(3), 30, "c")])
    assert result.amount_minor == 400
    assert sorted(result.incident_ids) == ["a", "b", "c"]


def test_caps_and_floor():
    down = [outage(at(3), 100, "a"), outage(at(4), 100, "b")]
    assert run(per_minute(caps={"per_incident_minor": 500}), down).amount_minor == 1000
    assert run(per_minute(caps={"monthly_minor": 700}), down).amount_minor == 700
    assert run(per_minute(caps={"monthly_fee_percent": "1"}), down).amount_minor == 1000
    assert run(per_minute(caps={"annual_minor": 900}), down, annual_used_minor=800).amount_minor == 100
    assert run(per_minute(floor_minor=5000), down).amount_minor == 5000


@pytest.mark.parametrize("policy,expected", [("greater_of", 10_000), ("additive", 10_600)])
def test_combination_is_explicit(policy, expected):
    t = terms(per_minute={"rate_minor": "10"}, combination=policy)
    assert run(t, [outage(at(3), 60)]).amount_minor == expected


def test_no_implicit_stacking():
    with pytest.raises(ValidationError):
        terms(per_minute={"rate_minor": "10"})


def test_outage_across_month_boundary_is_split():
    t = per_minute()
    down = [Outage("a", at(30, 23, 50), datetime(2026, 7, 1, 0, 20, tzinfo=UTC))]
    assert run(t, down).amount_minor == 100
    assert run(t, down, month=7).amount_minor == 200


def test_subscription_window_clips():
    t = per_minute()
    assert run(t, [outage(at(3), 60)], active=(at(4), at(30))).amount_minor == 0
