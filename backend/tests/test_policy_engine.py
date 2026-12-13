"""Illustrative ride-hailing policy. Figures are fixtures, not real platform terms."""
import pytest
from pydantic import ValidationError

from app.engine.policy import PolicyTerms, evaluate

POLICY = PolicyTerms.model_validate({
    "currency": "inr",
    "rules": [
        {"id": "rider_free_window", "event": "rider_cancelled", "description": "Free within 3 minutes of acceptance",
         "when": [{"fact": "minutes_since_accept", "op": "lte", "value": 3}]},
        {"id": "driver_late_waiver", "event": "rider_cancelled", "description": "Free if the driver is 5+ minutes late",
         "when": [{"fact": "driver_late_minutes", "op": "gte", "value": 5}]},
        {"id": "rider_late_cancel", "event": "rider_cancelled", "description": "10% of fare, max 100, to the driver",
         "legs": [{"payer": "rider", "payee": "driver", "label": "Cancellation fee",
                   "amount": {"type": "percent", "percent": "10", "of": "fare_minor", "cap_minor": 10000}}]},
        {"id": "no_show", "event": "rider_no_show", "description": "Driver waited 5+ minutes",
         "when": [{"fact": "driver_wait_minutes", "op": "gte", "value": 5}],
         "legs": [{"payer": "rider", "payee": "driver", "label": "No-show fee",
                   "amount": {"type": "fixed", "minor": 5000}},
                  {"payer": "driver", "payee": "platform", "label": "Service fee on no-show fee",
                   "amount": {"type": "fixed", "minor": 1000}}]},
        {"id": "driver_time_goodwill", "event": "rider_cancelled_free", "description": "Platform pays the driver's time",
         "when": [{"fact": "driver_km_driven", "op": "gte", "value": 1}],
         "legs": [{"payer": "platform", "payee": "driver", "label": "Time compensation",
                   "amount": {"type": "fixed", "minor": 4000}}]},
        {"id": "wrong_fare", "event": "fare_incorrect", "description": "Pay the driver the shortfall",
         "legs": [{"payer": "platform", "payee": "driver", "label": "Fare correction",
                   "amount": {"type": "difference", "of": "correct_fare_minor", "minus": "paid_fare_minor"}}]},
        {"id": "not_completed", "event": "charged_not_completed", "description": "Full refund to the rider",
         "legs": [{"payer": "platform", "payee": "rider", "label": "Refund",
                   "amount": {"type": "percent", "percent": "100", "of": "charged_minor"}}]},
    ],
})
BOTH = {"rider", "driver"}


def run(event, **facts):
    return evaluate(POLICY, event, facts, BOTH)


def test_pasted_example_rider_pays_nothing_driver_gets_forty():
    decision = run("rider_cancelled_free", driver_km_driven=2)
    assert decision.net == {"platform": -4000, "driver": 4000}
    assert "rider" not in decision.net


@pytest.mark.parametrize("facts,rule,driver_gets", [
    ({"minutes_since_accept": 2, "driver_late_minutes": 0, "fare_minor": 30000}, "rider_free_window", 0),
    ({"minutes_since_accept": 8, "driver_late_minutes": 6, "fare_minor": 30000}, "driver_late_waiver", 0),
    ({"minutes_since_accept": 8, "driver_late_minutes": 0, "fare_minor": 30000}, "rider_late_cancel", 3000),
    ({"minutes_since_accept": 8, "driver_late_minutes": 0, "fare_minor": 250000}, "rider_late_cancel", 10000),
])
def test_rider_cancellation_rules_in_order(facts, rule, driver_gets):
    decision = run("rider_cancelled", **facts)
    assert decision.rule_id == rule and decision.net.get("driver", 0) == driver_gets


def test_every_adjustment_balances():
    decision = run("rider_no_show", driver_wait_minutes=7)
    assert decision.net == {"rider": -5000, "driver": 4000, "platform": 1000}
    assert sum(decision.net.values()) == 0


def test_missing_evidence_goes_to_review_and_never_falls_through():
    # Without the late-driver fact, the rider must not be charged by the next rule.
    decision = run("rider_cancelled", minutes_since_accept=8, fare_minor=30000)
    assert (decision.status, decision.missing, decision.legs) == ("needs_review", ["driver_late_minutes"], [])


def test_missing_party_goes_to_review():
    decision = evaluate(POLICY, "rider_no_show", {"driver_wait_minutes": 7}, {"rider"})
    assert decision.status == "needs_review" and decision.missing == ["party:driver"]


def test_wrong_types_are_not_guessed():
    assert run("fare_incorrect", correct_fare_minor="300", paid_fare_minor=250).status == "needs_review"
    assert run("rider_cancelled", minutes_since_accept=True, driver_late_minutes=0, fare_minor=1).status == "needs_review"


def test_fare_shortfall_and_no_overpayment():
    assert run("fare_incorrect", correct_fare_minor=32000, paid_fare_minor=30000).net["driver"] == 2000
    assert run("fare_incorrect", correct_fare_minor=30000, paid_fare_minor=32000).status == "no_charge"


def test_unknown_event_is_reported_not_ignored():
    assert run("pickup_changed").status == "no_rule"


def test_explanation_names_rule_and_facts():
    text = "\n".join(run("rider_no_show", driver_wait_minutes=7).explanation)
    assert "Rule no_show" in text and "driver_wait_minutes = 7" in text and "rider pays driver 5000" in text


@pytest.mark.parametrize("bad", [
    {"payer": "rider", "payee": "rider", "label": "x", "amount": {"type": "fixed", "minor": 1}},
    {"payer": "rider", "payee": "driver", "label": "x", "amount": {"type": "percent", "of": "fare_minor"}},
    {"payer": "rider", "payee": "driver", "label": "x", "amount": {"type": "fixed", "minor": -1}},
])
def test_invalid_policies_are_refused(bad):
    with pytest.raises(ValidationError):
        PolicyTerms.model_validate({"currency": "inr", "rules": [{"id": "r", "event": "e", "description": "d", "legs": [bad]}]})
