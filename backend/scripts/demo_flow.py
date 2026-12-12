"""End-to-end demo against a running API, worker and demo target, using the Stripe sandbox."""
import sys
import time

import httpx

from app.config import settings
from app.seed import demo_password
from app.services.stripe_gateway import StripeGateway

API, TARGET = "http://127.0.0.1:8000", "http://127.0.0.1:9100"


def wait_for(label, fn, seconds=120):
    deadline = time.time() + seconds
    while time.time() < deadline:
        if value := fn():
            return value
        time.sleep(3)
    sys.exit(f"timed out waiting for {label}")


def main():
    api = httpx.Client(base_url=API, timeout=90)
    token = api.post("/api/auth/login", json={"email": "admin@demo.example.com", "password": demo_password()})
    api.headers["Authorization"] = f"Bearer {token.raise_for_status().json()['access_token']}"
    get = lambda path: api.get(path).raise_for_status().json()
    post = lambda path, body=None: api.post(path, json=body or {}).raise_for_status().json()

    customer = get("/api/customers")[0]
    stripe = StripeGateway(settings().stripe_secret_key).client
    invoice = stripe.invoices.create({"customer": customer["stripe_customer_id"], "currency": "inr",
                                      "collection_method": "send_invoice", "days_until_due": 14, "auto_advance": False})
    stripe.invoice_items.create({"customer": customer["stripe_customer_id"], "invoice": invoice.id, "currency": "inr",
                                 "amount": 1_300_000, "description": "Demo subscription"})
    print("draft invoice", invoice.id, stripe.invoices.retrieve(invoice.id).total)

    service = next(s for s in get("/api/services") if s["name"] == "Demo API")
    health = lambda: get(f"/api/services/{service['id']}/health")
    wait_for("healthy service", lambda: health()["status"] == "healthy")
    print("service healthy; switching it off")
    httpx.post(f"{TARGET}/down")
    incident = wait_for("confirmed incident",
                        lambda: next((i for i in health()["open_incidents"] if i["status"] == "confirmed"), None))
    print("incident confirmed; switching it back on")
    httpx.post(f"{TARGET}/up")
    done = wait_for("evaluated incident", lambda: (d := get(f"/api/incidents/{incident['id']}"))["status"] == "evaluated" and d)
    print("incident", " > ".join(e["to_status"] for e in done["events"]))

    for credit in get("/api/credits?status=pending_approval"):
        post(f"/api/credits/{credit['id']}/approve", {"note": "demo"})
        print("approved", credit["amount_minor"], credit["currency"])
    result = post("/api/credits/settle")
    for batch in result["batches"]:
        print("batch", batch["status"], batch["mechanism"], batch["amount_minor"], batch["error"] or "")
    print("skipped", result["skipped"])
    print("invoice total after credit", stripe.invoices.retrieve(invoice.id).total)
    print("finalized", stripe.invoices.finalize_invoice(invoice.id).status)
    time.sleep(15)


if __name__ == "__main__":
    main()
