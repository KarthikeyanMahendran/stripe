import hashlib
import hmac
import json
import time
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.models import Endpoint, Incident, IncidentEvent, ProbeResult, WebhookEvent
from app.security import encrypt
from app.services import monitoring, settlement
from app.services.monitoring import Outcome

T0 = datetime(2026, 6, 3, tzinfo=UTC)


def endpoint(w, **kw):
    row = w.add(Endpoint(provider_id=w.pid, service_id=w.service.id, url="https://example.com", **kw))
    w.db.commit()
    return row


def feed(w, ep, pattern, start=0):
    for i, mark in enumerate(pattern):
        kind = {"f": "failure", "s": "success", "m": "monitor_error"}[mark]
        monitoring.record(w.db, w.pid, ep.id, Outcome(kind), T0 + timedelta(minutes=start + i))
        w.db.commit()


def incidents(w):
    return list(w.db.scalars(select(Incident).where(Incident.provider_id == w.pid).order_by(Incident.started_at)
                             .execution_options(populate_existing=True)))


def test_one_incident_per_outage_with_full_history(world):
    w = world()
    ep = endpoint(w)
    feed(w, ep, "sffffmfss")
    [incident] = incidents(w)
    assert incident.status == "resolved"
    assert (incident.started_at, incident.ended_at) == (T0 + timedelta(minutes=1), T0 + timedelta(minutes=7))
    events = w.db.scalars(select(IncidentEvent.to_status).where(IncidentEvent.incident_id == incident.id)
                          .order_by(IncidentEvent.created_at)).all()
    assert events == ["detected", "verifying", "confirmed", "resolved"]


def test_false_positive_is_dismissed(world):
    w = world()
    feed(w, endpoint(w), "sfs")
    assert [i.status for i in incidents(w)] == ["dismissed"]


def test_monitor_errors_never_open_incidents(world):
    w = world()
    feed(w, endpoint(w), "mmmmm")
    assert incidents(w) == []


def test_duplicate_probe_is_ignored(world):
    w = world()
    ep = endpoint(w)
    for _ in range(3):
        monitoring.record(w.db, w.pid, ep.id, Outcome("failure"), T0)
        w.db.commit()
    assert len(w.db.scalars(select(ProbeResult).where(ProbeResult.endpoint_id == ep.id)).all()) == 1


def test_private_targets_are_blocked(world, client):
    w = world()
    response = client.post(f"/api/services/{w.service.id}/endpoints", headers=w.headers["admin"],
                           json={"url": "http://127.0.0.1:5432/"})
    assert response.status_code == 422


def test_secrets_are_never_returned(world, client):
    w = world()
    response = client.post(f"/api/services/{w.service.id}/endpoints", headers=w.headers["admin"],
                           json={"url": "https://example.com", "headers": {"x-key": "top-secret"}})
    assert response.status_code == 201 and response.json()["has_headers"]
    health = client.get(f"/api/services/{w.service.id}/health", headers=w.headers["viewer"])
    assert "top-secret" not in response.text + health.text


def test_tenants_cannot_see_each_other(world, client):
    a, b = world(), world()
    a.outage()
    credit = a.credits()[0].id
    for path in (f"/api/credits/{credit}", f"/api/services/{a.service.id}", f"/api/customers/{a.customer.id}/credits"):
        assert client.get(path, headers=b.headers["admin"]).status_code == 404
    assert client.post(f"/api/credits/{credit}/approve", headers=b.headers["admin"], json={}).status_code == 404
    assert client.get("/api/credits", headers=b.headers["admin"]).json() == []
    assert client.get("/api/portal/credits", headers=b.headers["customer"]).json() == []


def test_roles(world, client):
    w = world()
    w.outage()
    url = f"/api/credits/{w.credits()[0].id}/approve"
    assert client.post(url, json={}).status_code == 401
    assert client.post(url, headers=w.headers["viewer"], json={}).status_code == 403
    assert client.post(url, headers=w.headers["customer"], json={}).status_code == 403
    assert client.get("/api/credits", headers=w.headers["customer"]).status_code == 403
    assert client.post("/api/services", headers=w.headers["finance"], json={"name": "x"}).status_code == 403
    assert client.post(url, headers=w.headers["finance"], json={}).json()["status"] == "approved"


def test_manual_incident_creates_a_pending_credit_visible_to_the_customer(world, client):
    w = world()
    response = client.post("/api/incidents", headers=w.headers["admin"], json={
        "service_id": str(w.service.id), "note": "reported by status page",
        "started_at": "2026-06-03T00:00:00Z", "ended_at": "2026-06-03T00:10:00Z"})
    assert response.status_code == 201 and response.json()["status"] == "evaluated"
    [credit] = client.get("/api/portal/credits", headers=w.headers["customer"]).json()
    assert (credit["amount_minor"], credit["status"]) == (1000, "pending_approval")


def signed(body: str, secret="whsec_test"):
    stamp = int(time.time())
    digest = hmac.new(secret.encode(), f"{stamp}.{body}".encode(), hashlib.sha256).hexdigest()
    return {"stripe-signature": f"t={stamp},v1={digest}"}


def test_webhooks_are_verified_and_processed_once(world, client, monkeypatch, stripe_fake):
    w = world()
    secret = f"whsec_{w.pid.hex}"
    w.add(w.m.Integration(provider_id=w.pid, kind="stripe", secret_encrypted=encrypt("sk_test_x"),
                          webhook_secret_encrypted=encrypt(secret)))
    w.db.commit()
    monkeypatch.setattr(settlement, "gateway_for", lambda db, provider_id: stripe_fake)
    body = json.dumps({"id": "evt_1", "type": "invoice.paid", "data": {"object": {"id": "in_1"}}})
    assert client.post("/api/webhooks/stripe", content=body, headers=signed(body, "whsec_wrong")).status_code == 400
    assert client.post("/api/webhooks/stripe", content=body, headers=signed(body, secret)).json()["duplicate"] is False
    assert client.post("/api/webhooks/stripe", content=body, headers=signed(body, secret)).json()["duplicate"] is True
    [event] = w.db.scalars(select(WebhookEvent).where(WebhookEvent.provider_id == w.pid)).all()
    assert (event.status, event.attempts) == ("processed", 1)


def test_live_keys_are_refused(world, client):
    w = world()
    response = client.post("/api/integrations/stripe/connect", headers=w.headers["admin"],
                           json={"secret_key": "sk_live_nope"})
    assert response.status_code == 422


def test_probes_do_not_close_a_reported_incident(world, client):
    w = world()
    ep = endpoint(w)
    client.post("/api/incidents", headers=w.headers["admin"], json={
        "service_id": str(w.service.id), "note": "reported", "started_at": "2026-06-01T00:00:00Z"})
    feed(w, ep, "ssss")
    assert [i.status for i in incidents(w)] == ["confirmed"]


def test_portal_views(world, client):
    w = world()
    w.outage()
    head = w.headers["customer"]
    assert client.get("/api/portal/status", headers=head).json()[0]["status"] == "operational"
    assert len(client.get("/api/portal/incidents", headers=head).json()) == 1
    assert client.get("/api/portal/invoices", headers=head).json()["invoices_available"] is False


def test_contract_upload_and_extraction(world, client, monkeypatch):
    from app.services import extraction

    w = world()
    head = w.headers["admin"]
    created = client.post("/api/contracts", headers=head, data={"title": "SLA", "service_id": str(w.service.id)},
                          files={"file": ("sla.txt", b"Uptime 99.9%", "text/plain")})
    assert created.status_code == 201
    contract = created.json()["id"]
    monkeypatch.setattr(extraction, "extract", lambda data, media: {"model": "m", "proposed_terms": {}})
    assert client.post(f"/api/contracts/{contract}/extract", headers=head).json()["status"] == "completed"
    assert client.get(f"/api/contracts/{contract}/extraction", headers=head).json()["extraction"]["model"] == "m"


def test_bad_query_values_are_rejected(world, client):
    w = world()
    head = w.headers["admin"]
    assert client.get("/api/incidents?limit=-1", headers=head).status_code == 422
    assert client.get(f"/api/evaluations/preview?subscription_id={w.sub.id}&year=2026&month=13", headers=head).status_code == 422


def test_paid_invoice_is_recorded_once_from_stripe(world, client, monkeypatch, stripe_fake):
    w = world()
    secret = f"whsec_{w.pid.hex}"
    w.add(w.m.Integration(provider_id=w.pid, kind="stripe", secret_encrypted=encrypt("sk_test_x"),
                          webhook_secret_encrypted=encrypt(secret)))
    w.db.commit()
    monkeypatch.setattr(settlement, "gateway_for", lambda db, provider_id: stripe_fake)
    for event_id in ("evt_a", "evt_b"):  # two events for the same invoice
        body = json.dumps({"id": f"{event_id}_{w.pid.hex}", "type": "invoice.paid",
                           "data": {"object": {"id": "in_paid", "customer": w.customer.stripe_customer_id,
                                               "amount_paid": 1}}})
        client.post("/api/webhooks/stripe", content=body, headers=signed(body, secret))
    [payment] = client.get("/api/payments", headers=w.headers["viewer"]).json()
    assert payment["amount_paid_minor"] == 500000  # from Stripe, not the webhook body
