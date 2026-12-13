import json
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DatabaseError

from app.errors import DomainError
from app.models import ClientAlert, Provider, now
from app.security import encrypt
from app.services import alerts, evaluation, ledger, settlement
from tests.test_api import endpoint, feed

TERMS = {"currency": "usd", "timezone": "UTC", "per_minute": {"rate_minor": "100"}}


def approve_all(w):
    for entry in w.credits():
        if entry.status == "pending_approval":
            ledger.decide(w.db, w.users["admin"], entry.id, True)
    w.db.commit()


def budget(w, amount=5000, shadow=False):
    provider = w.db.get(Provider, w.pid)
    provider.goodwill_budget, provider.shadow_mode = {"usd": amount}, shadow
    w.db.commit()


def webhook(w, url="https://client.example.com/hooks"):
    w.customer.alert_webhook_url, w.customer.alert_secret_encrypted = url, encrypt("bbwh_secret")
    w.db.commit()


def client_alerts(w):
    return list(w.db.scalars(select(ClientAlert).where(ClientAlert.provider_id == w.pid)
                             .order_by(ClientAlert.created_at).execution_options(populate_existing=True)))


# Backtest

def backtest(client, **kw):
    body = {"terms": TERMS, "clients": [{"name": "Acme", "monthly_fee_minor": 500_000}],
            "outages": [{"start": "2026-06-03T00:00:00Z", "end": "2026-06-03T00:10:00Z"}], **kw}
    return client.post("/api/backtest", json=body)


def test_backtest_matches_the_live_engine_and_needs_no_account(world, client):
    w = world()
    w.outage(minutes=10)
    response = backtest(client)
    assert response.status_code == 200
    assert response.json()["total_minor"] == w.credits()[0].amount_minor == 1000


def test_backtest_carries_the_annual_cap_across_months(client):
    terms = {**TERMS, "caps": {"annual_minor": 1500}}
    outages = [{"start": f"2026-0{m}-03T00:00:00Z", "end": f"2026-0{m}-03T00:10:00Z"} for m in (5, 6)]
    months = backtest(client, terms=terms, outages=outages).json()["clients"][0]["months"]
    assert [m["amount_minor"] for m in months] == [1000, 500]


@pytest.mark.parametrize("change", [
    {"outages": [{"start": "2026-06-03T01:00:00Z", "end": "2026-06-03T00:00:00Z"}]},
    {"outages": [{"start": "2020-01-01T00:00:00Z", "end": "2026-01-01T00:00:00Z"}]},
    {"clients": [{"name": f"c{i}", "monthly_fee_minor": 1} for i in range(51)]},
    {"terms": {**TERMS, "per_minute": None}},
])
def test_backtest_rejects_bad_input(client, change):
    assert backtest(client, **change).status_code == 422


# Shadow mode

def test_shadow_mode_moves_no_money_and_sends_no_alerts(world, stripe_fake):
    w = world()
    budget(w, shadow=True)
    webhook(w)
    feed(w, endpoint(w), "fffss")
    approve_all(w)
    with pytest.raises(DomainError) as error:
        settlement.settle(w.db, w.pid, stripe_fake)
    assert error.value.code == "shadow_mode" and not stripe_fake.by_key
    assert {a.status for a in client_alerts(w)} == {"suppressed"}


# Client alerts

def test_alerts_are_queued_once_per_state(world):
    w = world()
    webhook(w)
    ep = endpoint(w)
    feed(w, ep, "fffffss")
    feed(w, ep, "ss", start=20)
    assert [(a.kind, a.status) for a in client_alerts(w)] == [("incident_confirmed", "pending"),
                                                              ("incident_resolved", "pending")]


def test_alert_delivery_is_signed_and_retried(world, monkeypatch):
    w = world()
    w.db.execute(text("update breachback.client_alerts set status = 'failed' where status = 'pending'"))  # other tests'
    webhook(w)
    feed(w, endpoint(w), "fff")
    sent, replies = [], [SimpleNamespace(status_code=500), SimpleNamespace(status_code=204)]
    monkeypatch.setattr(alerts.httpx, "post", lambda url, **kw: sent.append(kw) or replies.pop(0))
    assert alerts.deliver_due(w.db) == 0
    [alert] = client_alerts(w)
    assert (alert.status, alert.attempts, alert.last_error) == ("pending", 1, "HTTP 500")
    assert alerts.deliver_due(w.db) == 0  # not due yet
    alert.next_attempt_at = now() - timedelta(seconds=1)
    w.db.commit()
    assert alerts.deliver_due(w.db) == 1
    stamp, signature = (part.split("=", 1)[1] for part in sent[-1]["headers"]["breachback-signature"].split(","))
    assert alerts.sign("bbwh_secret", sent[-1]["content"], int(stamp)) == signature
    assert json.loads(sent[-1]["content"])["type"] == "incident.confirmed"


def test_alert_gives_up_after_max_attempts(world, monkeypatch):
    w = world()
    webhook(w)
    feed(w, endpoint(w), "fff")
    monkeypatch.setattr(alerts.httpx, "post", lambda url, **kw: SimpleNamespace(status_code=500))
    for _ in range(alerts.MAX_ATTEMPTS):
        w.db.execute(text("update breachback.client_alerts set next_attempt_at = now() where provider_id = :p"),
                     {"p": w.pid})
        w.db.commit()
        alerts.deliver_due(w.db)
    assert client_alerts(w)[0].status == "failed"


def test_clients_without_a_webhook_still_see_alerts_in_the_portal(world, client):
    w = world()
    feed(w, endpoint(w), "fff")
    assert client_alerts(w)[0].status == "not_configured"
    [alert] = client.get("/api/portal/alerts", headers=w.headers["customer"]).json()
    assert alert["kind"] == "incident_confirmed"


def test_portal_never_shows_internal_notes(world, client):
    w = world()
    secret_note = "internal: root cause was our expired certificate"
    client.post("/api/incidents", headers=w.headers["admin"], json={
        "service_id": str(w.service.id), "note": secret_note,
        "started_at": "2026-06-03T00:00:00Z", "ended_at": "2026-06-03T00:10:00Z"})
    portal = client.get("/api/portal/incidents", headers=w.headers["customer"]).text
    portal += client.get("/api/portal/alerts", headers=w.headers["customer"]).text
    assert "expired certificate" not in portal and "has recovered" in portal
    incident_id = client.get("/api/incidents", headers=w.headers["admin"]).json()[0]["id"]
    client.post(f"/api/incidents/{incident_id}/client-message", headers=w.headers["admin"],
                json={"message": "A network fault; fixed."})
    [row] = client.get("/api/portal/incidents", headers=w.headers["customer"]).json()
    assert row["summary"] == "A network fault; fixed."


def test_alert_webhook_secret_is_shown_once(world, client):
    w = world()
    url = f"/api/customers/{w.customer.id}/alert-webhook"
    response = client.put(url, headers=w.headers["admin"], json={"url": "https://client.example.com/hooks"}).json()
    assert response["signing_secret"].startswith("bbwh_")
    listed = client.get("/api/customers", headers=w.headers["admin"]).text
    assert response["signing_secret"] not in listed and '"alert_webhook_configured":true' in listed
    assert client.put(url, headers=w.headers["admin"], json={"url": "http://127.0.0.1/x"}).status_code == 422


# Goodwill

def goodwill(w, amount=1000, **kw):
    return ledger.create_goodwill(w.db, w.users["finance"], w.sub.id, amount, "sorry for the outage", **kw)


def test_goodwill_needs_a_budget_and_stays_within_it(world):
    w = world()
    with pytest.raises(DomainError) as error:
        goodwill(w)
    assert error.value.code == "no_goodwill_budget"
    budget(w, 1500)
    goodwill(w)
    with pytest.raises(DomainError) as error:
        goodwill(w, 600)
    assert error.value.code == "goodwill_budget_exceeded"
    assert goodwill(w, 500, idempotency_key="k").id == goodwill(w, 500, idempotency_key="k").id


def test_goodwill_survives_recalculation_and_skips_the_cap(world):
    w = world(terms={"per_minute": {"rate_minor": "100"}, "caps": {"monthly_minor": 1000, "annual_minor": 1000}})
    budget(w)
    incident = w.outage(minutes=30, month=date.today().month if date.today().year == 2026 else 6)
    gift = goodwill(w, 2000, incident_id=incident.id)
    approve_all(w)
    month = w.credits()[0].period_start
    assert evaluation.evaluate(w.db, w.pid, w.sub.id, month.year, month.month).status == "unchanged"
    w.db.commit()
    kinds = sorted((c.kind, c.amount_minor, c.status) for c in w.credits())
    assert kinds == [("goodwill", 2000, "approved"), ("sla", 1000, "approved")]
    assert gift.rule_version_id is None


def test_goodwill_settles_separately_and_is_labelled(world, stripe_fake):
    w = world()
    budget(w)
    w.outage()
    goodwill(w)
    approve_all(w)
    labels = []
    original = stripe_fake.create
    stripe_fake.create = lambda batch, customer, description, key: labels.append(description) or original(
        batch, customer, description, key)
    batches, _ = settlement.settle(w.db, w.pid, stripe_fake)
    assert sorted(b.amount_minor for b in batches) == [1000, 1000]
    assert sorted(labels) == ["Goodwill credit (1 item)", "SLA service credit (1 item)"]


def test_goodwill_reversal_frees_budget(world):
    w = world()
    budget(w, 1000)
    gift = goodwill(w)
    ledger.decide(w.db, w.users["admin"], gift.id, True)
    reversal = ledger.reverse(w.db, w.users["admin"], gift.id, "duplicate")
    assert reversal.kind == "goodwill"
    assert goodwill(w).amount_minor == 1000


def test_ledger_kind_cannot_be_rewritten(world):
    w = world()
    w.outage()
    with pytest.raises(DatabaseError):
        w.db.execute(text("update breachback.credit_entries set kind = 'goodwill' where provider_id = :p"), {"p": w.pid})
    w.db.rollback()


# Impact, settings and isolation

def test_impact_shows_clients_revenue_and_credit(world, client):
    w = world()
    budget(w)
    incident = w.outage(minutes=10)
    goodwill(w, 700, incident_id=incident.id)
    w.db.commit()
    impact = client.get(f"/api/incidents/{incident.id}/impact", headers=w.headers["viewer"]).json()
    [row] = impact["clients"]
    assert (row["annual_revenue_minor"], row["credit_recorded_minor"], row["goodwill_minor"]) == (6_000_000, 1000, 700)
    assert row["estimated_period_credit_minor"] == 1000
    assert impact["totals"][0]["clients"] == 1


def test_new_routes_respect_roles_and_tenants(world, client):
    a, b = world(), world()
    incident = a.outage()
    assert client.get(f"/api/incidents/{incident.id}/impact", headers=b.headers["admin"]).status_code == 404
    assert client.get("/api/alerts", headers=b.headers["admin"]).json() == []
    assert client.put("/api/settings", headers=a.headers["finance"], json={"shadow_mode": True}).status_code == 403
    assert client.post("/api/goodwill", headers=a.headers["viewer"], json={
        "subscription_id": str(a.sub.id), "amount_minor": 1, "note": "abc"}).status_code == 403
    assert client.post("/api/goodwill", headers=b.headers["admin"], json={
        "subscription_id": str(a.sub.id), "amount_minor": 1, "note": "abc"}).status_code == 404
    settings = client.put("/api/settings", headers=a.headers["admin"],
                          json={"shadow_mode": True, "goodwill_budget": {"usd": 900}}).json()
    assert settings["shadow_mode"] and settings["goodwill_budget"] == {"usd": 900}
    assert client.get("/api/settings", headers=b.headers["viewer"]).json()["shadow_mode"] is False


def test_founder_summary(world, client):
    w = world(terms={"per_minute": {"rate_minor": "100"}, "uptime_commitment": "99.9"})
    budget(w)
    incident = w.outage(minutes=10, month=date.today().month if date.today().year == 2026 else 6)
    goodwill(w, 700, incident_id=incident.id)
    approve_all(w)
    other = world()
    other.outage()
    out = client.get("/api/reports/summary", headers=w.headers["viewer"]).json()
    assert out["currency"] == "usd" and len(out["monthly"]) == 6
    month = next(m for m in out["monthly"] if m["sla_minor"])
    assert (month["sla_minor"], month["goodwill_minor"]) == (1000, 700)
    [svc] = out["services"]
    assert svc["commitment_percent"] == 99.9
    assert out["clients"][0]["annual_revenue_minor"] == 6_000_000
    assert out["attention"]["credits_pending"] == 0
