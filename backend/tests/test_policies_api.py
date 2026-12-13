import pytest
from sqlalchemy import text
from sqlalchemy.exc import DatabaseError

from tests.test_policy_engine import POLICY

TERMS = POLICY.model_dump(mode="json") | {"auto_approve_max_minor": 5000}


def setup(world, client):
    w = world()
    head = w.headers["admin"]
    policy = client.post("/api/policies", headers=head, json={
        "name": "Rides", "terms": TERMS, "effective_from": "2026-01-01T00:00:00Z"}).json()
    client.post(f"/api/policies/{policy['id']}/approve", headers=head, json={"decision": "approve"})
    return w, head, policy["id"]


def event(client, head, policy_id, external_id="trip-1", event_type="rider_cancelled", **facts):
    return client.post("/api/events", headers=head, json={
        "policy_id": policy_id, "external_id": external_id, "event_type": event_type,
        "occurred_at": "2026-06-03T10:00:00Z", "facts": facts,
        "parties": {"rider": "rider_42", "driver": "driver_7"}})


def test_simulate_needs_no_account_and_stores_nothing(client):
    body = {"terms": TERMS, "event_type": "rider_cancelled_free", "facts": {"driver_km_driven": 2}}
    result = client.post("/api/policies/simulate", json=body).json()
    assert result["net"] == {"platform": -4000, "driver": 4000}


def test_event_creates_balanced_legs_with_party_ids(world, client):
    w, head, policy_id = setup(world, client)
    out = event(client, head, policy_id, minutes_since_accept=8, driver_late_minutes=0, fare_minor=30000).json()
    adjustment = out["adjustment"]
    assert (adjustment["status"], adjustment["total_minor"]) == ("approved", 3000)  # within auto-approve limit
    [leg] = adjustment["legs"]
    assert (leg["payer_ref"], leg["payee_ref"], leg["amount_minor"]) == ("rider_42", "driver_7", 3000)


def test_events_are_idempotent(world, client):
    w, head, policy_id = setup(world, client)
    first = event(client, head, policy_id, minutes_since_accept=2, driver_late_minutes=0, fare_minor=1)
    again = event(client, head, policy_id, minutes_since_accept=2, driver_late_minutes=0, fare_minor=1)
    assert first.json()["id"] == again.json()["id"] and first.json()["adjustment"]["status"] == "not_required"
    assert event(client, head, policy_id, minutes_since_accept=9, driver_late_minutes=0, fare_minor=1).status_code == 409


def test_missing_evidence_waits_and_can_be_completed_once(world, client):
    w, head, policy_id = setup(world, client)
    out = event(client, head, policy_id, minutes_since_accept=8, fare_minor=300000).json()
    assert out["adjustment"]["status"] == "needs_review" and out["adjustment"]["legs"] == []
    url = f"/api/events/{out['id']}/facts"
    assert client.post(url, headers=head, json={"facts": {"minutes_since_accept": 1}}).status_code == 422
    completed = client.post(url, headers=head, json={"facts": {"driver_late_minutes": 0}}).json()
    assert (completed["status"], completed["total_minor"]) == ("pending_approval", 10000)  # above auto limit
    assert client.post(url, headers=head, json={"facts": {"x": 1}}).status_code == 409
    assert client.post(f"/api/adjustments/{completed['id']}/approve", headers=w.headers["finance"],
                       json={}).json()["status"] == "approved"


def test_event_before_any_approved_version_waits_for_review(world, client):
    w = world()
    head = w.headers["admin"]
    policy = client.post("/api/policies", headers=head, json={
        "name": "Rides", "terms": TERMS, "effective_from": "2026-07-01T00:00:00Z"}).json()
    client.post(f"/api/policies/{policy['id']}/approve", headers=head, json={"decision": "approve"})
    out = event(client, head, policy["id"], minutes_since_accept=2, driver_late_minutes=0, fare_minor=1).json()
    assert (out["adjustment"]["decision"], out["adjustment"]["status"]) == ("no_rule", "needs_review")


def test_new_terms_cannot_rewrite_evaluated_events(world, client):
    w, head, policy_id = setup(world, client)
    event(client, head, policy_id, minutes_since_accept=2, driver_late_minutes=0, fare_minor=1)
    client.post(f"/api/policies/{policy_id}/versions", headers=head,
                json={"terms": TERMS, "effective_from": "2026-05-01T00:00:00Z"})
    response = client.post(f"/api/policies/{policy_id}/approve", headers=head, json={"decision": "approve"})
    assert response.json()["error"]["code"] == "events_already_evaluated"


@pytest.mark.parametrize("statement", [
    "update breachback.adjustment_legs set amount_minor = 1 where provider_id = :p",
    "update breachback.adjustments set total_minor = 1 where provider_id = :p",
    "update breachback.policy_versions set terms = '{}' where provider_id = :p",
    "delete from breachback.marketplace_events where provider_id = :p",
])
def test_decided_records_cannot_be_rewritten(world, client, db, statement):
    w, head, policy_id = setup(world, client)
    event(client, head, policy_id, minutes_since_accept=8, driver_late_minutes=0, fare_minor=30000)
    with pytest.raises(DatabaseError):
        db.execute(text(statement), {"p": w.pid})
    db.rollback()


def test_roles_and_tenants(world, client):
    a, head, policy_id = setup(world, client)
    b = world()
    out = event(client, head, policy_id, minutes_since_accept=8, driver_late_minutes=0, fare_minor=300000).json()
    adjustment = out["adjustment"]["id"]
    assert event(client, b.headers["admin"], policy_id, fare_minor=1).status_code == 404
    assert client.get(f"/api/adjustments/{adjustment}", headers=b.headers["admin"]).status_code == 404
    assert client.get("/api/events", headers=b.headers["viewer"]).json() == []
    assert client.post(f"/api/adjustments/{adjustment}/approve", headers=a.headers["viewer"], json={}).status_code == 403
    assert event(client, a.headers["finance"], policy_id, "trip-2", fare_minor=1).status_code == 403
    assert client.post(f"/api/adjustments/{adjustment}/reject", headers=a.headers["finance"], json={}).status_code == 422
