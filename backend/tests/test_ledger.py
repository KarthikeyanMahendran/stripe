from datetime import timedelta

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DatabaseError

from app.errors import DomainError
from app.models import now
from app.services import evaluation, ledger, rules, settlement
from app.services.stripe_gateway import Permanent, Transient


def approve_all(w):
    for entry in w.credits():
        if entry.status == "pending_approval":
            ledger.decide(w.db, w.users["admin"], entry.id, True)
    w.db.commit()


def test_evaluation_is_idempotent_and_adds_only_the_difference(world):
    w = world()
    incident = w.outage(minutes=10)
    assert [c.amount_minor for c in w.credits()] == [1000]
    evaluation.evaluate_incident(w.db, w.pid, incident.id)
    evaluation.evaluate(w.db, w.pid, w.sub.id, 2026, 6)
    w.db.commit()
    assert len(w.credits()) == 1
    w.outage(start_minute=600, minutes=5)
    assert [c.amount_minor for c in w.credits()] == [1000, 500]
    assert incident.id and w.credits()[0].snapshot["calculation"]["total_minor"] == 1000


def test_duplicate_incidents_earn_nothing_extra(world):
    w = world()
    w.outage(minutes=10)
    w.outage(minutes=10)
    assert [c.amount_minor for c in w.credits()] == [1000]


def test_threshold_waits_for_the_period_to_close(world):
    w = world(terms={"uptime_commitment": "99.9", "threshold": {"tiers": [{"below": "99.9", "percent": 10}]}})
    assert evaluation.evaluate(w.db, w.pid, w.sub.id, 2099, 1).status == "period_open"


def new_version(w, rate, effective):
    from app.engine.terms import SlaTerms

    terms = SlaTerms.model_validate({"currency": "usd", "timezone": "UTC", "per_minute": {"rate_minor": rate}})
    version = rules.add_version(w.db, w.rule, terms, effective, None, w.users["admin"].id)
    return rules.decide(w.db, w.pid, version.id, w.users["admin"].id, True)


def test_rule_version_follows_the_incident_date(world):
    from datetime import date

    w = world()
    new_version(w, "300", date(2026, 7, 1))
    w.db.commit()
    w.outage(month=6)
    w.outage(month=7)
    assert [c.amount_minor for c in w.credits()] == [1000, 3000]


def test_approval_cannot_rewrite_credited_history(world):
    from datetime import date

    w = world()
    w.outage(month=6)
    with pytest.raises(DomainError) as error:
        new_version(w, "300", date(2026, 3, 1))
    assert error.value.code == "period_already_credited"


@pytest.mark.parametrize("statement", [
    "update breachback.credit_entries set amount_minor = 1 where provider_id = :p",
    "delete from breachback.credit_entries where provider_id = :p",
    "update breachback.sla_rule_versions set terms = '{}' where provider_id = :p",
    "delete from breachback.audit_logs where provider_id = :p",
])
def test_database_refuses_to_rewrite_history(world, statement):
    w = world()
    w.outage()
    with pytest.raises(DatabaseError):
        w.db.execute(text(statement), {"p": w.pid})
    w.db.rollback()


def test_reversal_is_a_new_entry_and_is_not_reissued(world):
    w = world()
    w.outage()
    approve_all(w)
    original = w.credits()[0]
    ledger.reverse(w.db, w.users["admin"], original.id, "issued in error")
    w.db.commit()
    evaluation.evaluate(w.db, w.pid, w.sub.id, 2026, 6)
    w.db.commit()
    assert [(c.entry_type, c.amount_minor) for c in w.credits()] == [("credit", 1000), ("reversal", -1000)]
    with pytest.raises(DomainError):
        ledger.reverse(w.db, w.users["admin"], original.id, "twice")


def test_rejected_credit_stays_decided(world):
    w = world()
    w.outage()
    ledger.decide(w.db, w.users["finance"], w.credits()[0].id, False, "not covered")
    w.db.commit()
    evaluation.evaluate(w.db, w.pid, w.sub.id, 2026, 6)
    assert [c.status for c in w.credits()] == ["rejected"]


def test_high_value_needs_admin(world):
    w = world()
    w.outage(minutes=2000)
    entry = w.credits()[0]
    with pytest.raises(DomainError) as error:
        ledger.decide(w.db, w.users["finance"], entry.id, True)
    assert error.value.code == "high_value"


def test_settlement_aggregates_and_applies_once(world, stripe_fake):
    w = world()
    w.outage(minutes=10)
    w.outage(start_minute=600, minutes=5)
    assert settlement.settle(w.db, w.pid, stripe_fake) == ([], [])  # pending money never moves
    approve_all(w)
    batches, _ = settlement.settle(w.db, w.pid, stripe_fake)
    assert [(b.amount_minor, b.status) for b in batches] == [(1500, "applied")]
    assert settlement.settle(w.db, w.pid, stripe_fake) == ([], [])
    assert {c.status for c in w.credits()} == {"applied"}


def test_lost_response_does_not_apply_twice(world, stripe_fake):
    w = world()
    w.outage()
    approve_all(w)
    lost = Transient("timeout")
    lost.after_write = True
    stripe_fake.fail = [lost]
    batches, _ = settlement.settle(w.db, w.pid, stripe_fake)
    assert batches[0].status == "processing" and w.credits()[0].status == "approved"
    settlement.reconcile(w.db, w.pid, stripe_fake)
    assert w.credits()[0].status == "applied" and len(stripe_fake.by_key) == 1


def test_permanent_failure_releases_credits_for_retry(world, stripe_fake):
    w = world()
    w.outage()
    approve_all(w)
    stripe_fake.fail = [Permanent("bad request")]
    batches, _ = settlement.settle(w.db, w.pid, stripe_fake)
    assert batches[0].status == "failed" and w.credits()[0].status == "settlement_failed"
    settlement.settle(w.db, w.pid, stripe_fake)
    assert w.credits()[0].status == "applied"


def test_reconcile_notices_a_voided_credit(world, stripe_fake):
    w = world()
    w.outage()
    approve_all(w)
    batches, _ = settlement.settle(w.db, w.pid, stripe_fake)
    stripe_fake.voided.add(batches[0].stripe_object_id)
    assert settlement.reconcile(w.db, w.pid, stripe_fake)["voided"] == 1
    assert w.credits()[0].status == "settlement_failed"


def test_expired_credit_is_not_settled(world, stripe_fake):
    w = world(terms={"per_minute": {"rate_minor": "100"}, "expiry_days": 30})
    w.outage()
    approve_all(w)
    w.db.execute(text("update breachback.credit_entries set expires_at = :t where provider_id = :p"),
                 {"t": now() - timedelta(days=1), "p": w.pid})
    w.db.commit()
    settlement.settle(w.db, w.pid, stripe_fake)
    assert w.credits()[0].status == "expired" and not stripe_fake.by_key


def test_crash_after_stripe_write_is_safe_after_the_key_expires(world, stripe_fake):
    w = world()
    w.outage()
    approve_all(w)
    crash = RuntimeError("process died")
    crash.after_write = True
    stripe_fake.fail = [crash]
    with pytest.raises(RuntimeError):
        settlement.settle(w.db, w.pid, stripe_fake)
    w.db.rollback()
    stripe_fake.by_key.clear()  # Stripe forgets keys after 24h
    settlement.reconcile(w.db, w.pid, stripe_fake)
    assert w.credits()[0].status == "applied" and not stripe_fake.by_key


@pytest.mark.parametrize("undo", ["reject", "reverse"])
def test_lower_recalculation_never_claws_back_twice(world, undo):
    w = world()
    w.outage()
    if undo == "reject":
        ledger.decide(w.db, w.users["admin"], w.credits()[0].id, False, "no")
    else:
        approve_all(w)
        ledger.reverse(w.db, w.users["admin"], w.credits()[0].id, "error")
    before = len(w.credits())
    w.add(w.m.MaintenanceWindow(provider_id=w.pid, service_id=w.service.id, starts_at=now().replace(2026, 6, 3, 0, 0),
                                ends_at=now().replace(2026, 6, 4, 0, 0), announced_at=now().replace(2026, 5, 1)))
    from app.engine.terms import SlaTerms
    terms = SlaTerms.model_validate(w.version.terms | {"maintenance": {"excluded": True}})
    w.add(w.m.SlaRuleVersion(provider_id=w.pid, rule_id=w.rule.id, version=2, status="approved",
                             effective_from=w.version.effective_from.replace(month=6),
                             terms=terms.model_dump(mode="json")))
    w.db.commit()
    assert evaluation.evaluate(w.db, w.pid, w.sub.id, 2026, 6).status == "unchanged"
    assert len(w.credits()) == before
