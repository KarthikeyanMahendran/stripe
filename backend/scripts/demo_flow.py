"""The demo story against a running API, worker and demo target, using the Stripe sandbox."""
import json
import sys
import time
from datetime import UTC, datetime, timedelta

import httpx

from app.config import settings
from app.seed import demo_password
from app.services.alerts import sign
from app.services.stripe_gateway import StripeGateway

API, TARGET = "http://127.0.0.1:8000", "http://127.0.0.1:9100"


def wait_for(label, fn, seconds=150):
    deadline = time.time() + seconds
    while time.time() < deadline:
        if value := fn():
            return value
        time.sleep(3)
    sys.exit(f"timed out waiting for {label}")


def rupees(minor):
    return f"₹{minor / 100:,.2f}"


def main():
    api = httpx.Client(base_url=API, timeout=90)
    token = api.post("/api/auth/login", json={"email": "admin@demo.example.com", "password": demo_password()})
    api.headers["Authorization"] = f"Bearer {token.raise_for_status().json()['access_token']}"
    get = lambda path: api.get(path).raise_for_status().json()
    post = lambda path, body=None: api.post(path, json=body or {}).raise_for_status().json()
    put = lambda path, body: api.put(path, json=body).raise_for_status().json()

    customer = get("/api/customers")[0]
    service = next(s for s in get("/api/services") if s["name"] == "Demo API")
    sub = next(s for s in get(f"/api/subscriptions?customer_id={customer['id']}") if s["service_id"] == service["id"])
    rule = next(r for r in get(f"/api/sla-rules?service_id={service['id']}"))
    terms = next(v for v in reversed(rule["versions"]) if v["status"] == "approved")["terms"]

    print("1. Backtest, no account or keys")
    start = datetime.now(UTC) - timedelta(days=40)
    outages = [{"start": (start + timedelta(days=d)).isoformat(), "end": (start + timedelta(days=d, minutes=m)).isoformat()}
               for d, m in ((0, 12), (9, 45))]
    result = httpx.post(f"{API}/api/backtest", json={
        "terms": terms, "outages": outages,
        "clients": [{"name": customer["name"], "monthly_fee_minor": sub["monthly_fee_minor"]}]}).raise_for_status().json()
    print("   would have owed", rupees(result["total_minor"]), "for 2 past outages")

    print("2. Shadow mode")
    put("/api/settings", {"shadow_mode": True, "goodwill_budget": {"inr": 200_000}})
    blocked = api.post("/api/credits/settle", json={})
    print("   settle while in shadow mode:", blocked.status_code, blocked.json()["error"]["code"])
    put("/api/settings", {"shadow_mode": False})

    print("3. Go live")
    secret = put(f"/api/customers/{customer['id']}/alert-webhook", {"url": f"{TARGET}/alerts"})["signing_secret"]
    stripe = StripeGateway(settings().stripe_secret_key).client
    invoice = stripe.invoices.create({"customer": customer["stripe_customer_id"], "currency": "inr",
                                      "collection_method": "send_invoice", "days_until_due": 14, "auto_advance": False})
    stripe.invoice_items.create({"customer": customer["stripe_customer_id"], "invoice": invoice.id, "currency": "inr",
                                 "amount": 1_300_000, "description": "Demo subscription"})
    health = lambda: get(f"/api/services/{service['id']}/health")
    wait_for("healthy service", lambda: health()["status"] == "healthy")
    seen = len(httpx.get(f"{TARGET}/alerts").json())
    httpx.post(f"{TARGET}/down")
    incident = wait_for("confirmed incident",
                        lambda: next((i for i in health()["open_incidents"] if i["status"] == "confirmed"), None))
    alert = wait_for("client alert", lambda: httpx.get(f"{TARGET}/alerts").json()[seen:])[0]
    stamp, signature = (p.split("=", 1)[1] for p in alert["signature"].split(","))
    print("   client alerted:", json.loads(alert["body"])["message"])
    print("   signature valid:", sign(secret, alert["body"], int(stamp)) == signature)

    print("4. Impact")
    impact = get(f"/api/incidents/{incident['id']}/impact")
    for row in impact["clients"]:
        print(f"   {row['customer_name']}: {rupees(row['annual_revenue_minor'])}/year at risk, "
              f"credit this month so far {rupees(row['estimated_period_credit_minor'] or 0)}")

    print("5. Make it right")
    httpx.post(f"{TARGET}/up")
    wait_for("evaluated incident", lambda: get(f"/api/incidents/{incident['id']}")["status"] == "evaluated")
    for credit in get("/api/credits?status=pending_approval"):
        post(f"/api/credits/{credit['id']}/approve", {"note": "demo"})
        print("   approved SLA credit", rupees(credit["amount_minor"]))
    gift = post("/api/goodwill", {"subscription_id": sub["id"], "incident_id": incident["id"], "amount_minor": 50_000,
                                  "note": "Sorry for the disruption"})
    post(f"/api/credits/{gift['id']}/approve", {"note": "demo"})
    print("   approved goodwill", rupees(gift["amount_minor"]))
    for batch in post("/api/credits/settle")["batches"]:
        print(f"   settled {rupees(batch['amount_minor'])} as {batch['mechanism']}: {batch['status']}")
    final = stripe.invoices.retrieve(invoice.id)
    print("   invoice", rupees(1_300_000), "->", rupees(final.total))
    for line in stripe.invoices.line_items.list(invoice.id).data:
        print("    -", line.description, rupees(line.amount))
    alerts = get(f"/api/alerts?incident_id={incident['id']}")
    print("   client alerts:", ", ".join(f"{a['kind']} {a['status']}" for a in reversed(alerts)))


if __name__ == "__main__":
    main()
