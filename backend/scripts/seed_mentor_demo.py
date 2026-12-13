"""Northwind Cloud: a fictional SaaS provider with six months of history, for walkthroughs.

Credits, caps and adjustments are calculated by the real engine. Payment history and alert delivery
results are filled in directly, since they would need real Stripe charges and live client endpoints.
Run once: python -m scripts.seed_mentor_demo
"""
import random
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select

from app.config import settings
from app.db import session_factory
from app.engine.policy import PolicyTerms
from app.engine.terms import SlaTerms
from app.models import (ClientAlert, CreditEntry, Customer, Incident, Integration, MarketplaceEvent, Payment,
                        Policy, Provider, Service, SlaRule, Subscription, User, now)
from app.security import encrypt, hash_password
from app.services import alerts, evaluation, ledger, policies, rules
from app.services.incidents import add_event

NAME = "Northwind Cloud"
PASSWORD = "BreachBack@2026"
START = date(2026, 1, 1)
random.seed(7)

SERVICES = {
    "Payments API": {"per_minute": {"rate_minor": "4000", "minute_rounding": "up"}, "caps": {"monthly_fee_percent": "50"},
                     "min_duration_seconds": 120},
    "Checkout": {"uptime_commitment": "99.9", "threshold": {"tiers": [{"below": "99.9", "percent": "10"},
                                                                     {"below": "99", "percent": "25"}]}},
    "Notifications": {"uptime_commitment": "99.5", "threshold": {"tiers": [{"below": "99.5", "percent": "5"},
                                                                          {"below": "98", "percent": "15"}]}},
    "Analytics": {"per_minute": {"rate_minor": "1000"}, "caps": {"monthly_fee_percent": "20"},
                  "coverage": {"mode": "schedule", "weekly": {d: [{"start": "09:00", "end": "19:00"}]
                                                             for d in ("mon", "tue", "wed", "thu", "fri")}}},
}
# Client: (monthly fee in rupees per service, services)
CLIENTS = {
    "Zestly Foods": (60_000, ["Payments API", "Checkout", "Notifications"]),
    "Kirana Kart": (25_000, ["Payments API", "Checkout"]),
    "UrbanRide": (90_000, ["Payments API", "Notifications"]),
    "FinBridge": (120_000, ["Payments API", "Checkout", "Analytics"]),
    "MediQuick": (35_000, ["Checkout", "Notifications"]),
    "ShopLane": (18_000, ["Checkout"]),
    "EduNest": (12_000, ["Notifications", "Analytics"]),
    "TravelMint": (45_000, ["Payments API", "Analytics"]),
}
WEBHOOKS = {"Zestly Foods", "UrbanRide", "FinBridge", "MediQuick"}
# (service, days ago, IST hour, minutes, internal note, client message)
OUTAGES = [
    ("Payments API", 168, 20, 38, "DB failover after disk alert", "Card payments failed for about 38 minutes. Fixed by switching to a standby database."),
    ("Checkout", 160, 13, 95, "Bad deploy, rolled back", "Checkout was unavailable during a release. We rolled it back."),
    ("Notifications", 141, 9, 240, "SMS vendor outage", "SMS and email notifications were delayed because of a provider outage."),
    ("Payments API", 122, 19, 12, "Rate limiter misconfig", ""),
    ("Analytics", 110, 11, 70, "Warehouse query storm", "Dashboards were slow to load. Reports caught up afterwards."),
    ("Checkout", 97, 21, 18, "Expired TLS cert on edge", "Some customers saw a security warning at checkout for 18 minutes."),
    ("Payments API", 85, 20, 54, "Upstream bank gateway timeout", "Card payments failed intermittently because a bank gateway was slow."),
    ("Notifications", 70, 8, 35, "Queue backlog", ""),
    ("Checkout", 58, 12, 420, "Region outage at cloud provider", "Checkout was down while our cloud provider recovered a region."),
    ("Payments API", 40, 19, 9, "Connection pool exhausted", ""),
    ("Analytics", 33, 15, 25, "ETL job lock", ""),
    ("Payments API", 21, 20, 46, "Cache cluster restart", "Payments were slow and some failed for about 45 minutes."),
    ("Checkout", 9, 14, 31, "Feature flag rollout", "Checkout failed for some shoppers during a rollout. It was switched off."),
    ("Payments API", 4, 21, 17, "DNS change propagation", ""),
    ("Notifications", 2, 10, 52, "Email provider throttling", "Emails were delayed for about an hour."),
]
RIDE_EVENTS = [
    ("rider_cancelled", {"minutes_since_accept": 2, "driver_km_driven": 2, "driver_late_minutes": 0, "fare_minor": 30000}),
    ("rider_cancelled", {"minutes_since_accept": 1, "driver_km_driven": 0, "driver_late_minutes": 0, "fare_minor": 18000}),
    ("rider_cancelled", {"minutes_since_accept": 9, "driver_km_driven": 3, "driver_late_minutes": 7, "fare_minor": 26000}),
    ("rider_cancelled", {"minutes_since_accept": 8, "driver_km_driven": 4, "driver_late_minutes": 0, "fare_minor": 42000}),
    ("rider_cancelled", {"minutes_since_accept": 12, "driver_km_driven": 5, "fare_minor": 150000}),
    ("driver_cancelled", {"valid_reason": False, "fare_minor": 35000}),
    ("driver_cancelled", {"valid_reason": True, "fare_minor": 22000}),
    ("rider_no_show", {"driver_wait_minutes": 7}),
    ("rider_no_show", {"driver_wait_minutes": 3}),
    ("fare_incorrect", {"correct_fare_minor": 32000, "paid_fare_minor": 29500}),
    ("charged_not_completed", {"charged_minor": 27500}),
    ("pickup_changed", {"extra_km": 6}),
]


def ride_policy() -> dict:
    """Same illustrative rules as the Policies screen template. Not any real platform's terms."""
    pct = lambda of: {"type": "percent", "percent": "10", "of": of, "cap_minor": 10000}
    return {"currency": "inr", "auto_approve_max_minor": 5000, "rules": [
        {"id": "free_window_driver_moving", "event": "rider_cancelled",
         "description": "Rider cancels within 3 minutes, but the driver already drove: the platform pays the driver",
         "when": [{"fact": "minutes_since_accept", "op": "lte", "value": 3}, {"fact": "driver_km_driven", "op": "gte", "value": 1}],
         "legs": [{"payer": "platform", "payee": "driver", "label": "Time compensation", "amount": {"type": "fixed", "minor": 4000}}]},
        {"id": "free_window", "event": "rider_cancelled", "description": "Rider cancels within 3 minutes: free",
         "when": [{"fact": "minutes_since_accept", "op": "lte", "value": 3}]},
        {"id": "driver_late", "event": "rider_cancelled", "description": "Driver 5+ minutes late: free for the rider",
         "when": [{"fact": "driver_late_minutes", "op": "gte", "value": 5}]},
        {"id": "late_cancel", "event": "rider_cancelled", "description": "Late cancellation: 10% of fare, at most 100, to the driver",
         "legs": [{"payer": "rider", "payee": "driver", "label": "Cancellation fee", "amount": pct("fare_minor")}]},
        {"id": "driver_cancel_no_reason", "event": "driver_cancelled", "description": "Driver cancels without a valid reason",
         "when": [{"fact": "valid_reason", "op": "eq", "value": False}],
         "legs": [{"payer": "driver", "payee": "rider", "label": "Driver cancellation penalty", "amount": pct("fare_minor")}]},
        {"id": "driver_cancel_valid", "event": "driver_cancelled", "description": "Driver cancels for a valid reason: no one pays"},
        {"id": "no_show", "event": "rider_no_show", "description": "Driver arrived and waited 5+ minutes",
         "when": [{"fact": "driver_wait_minutes", "op": "gte", "value": 5}],
         "legs": [{"payer": "rider", "payee": "driver", "label": "No-show fee", "amount": {"type": "fixed", "minor": 5000}}]},
        {"id": "wrong_fare", "event": "fare_incorrect", "description": "Driver underpaid: the platform pays the shortfall",
         "legs": [{"payer": "platform", "payee": "driver", "label": "Fare correction",
                   "amount": {"type": "difference", "of": "correct_fare_minor", "minus": "paid_fare_minor"}}]},
        {"id": "not_completed", "event": "charged_not_completed", "description": "Charged for a trip that did not happen: full refund",
         "legs": [{"payer": "platform", "payee": "rider", "label": "Refund",
                   "amount": {"type": "percent", "percent": "100", "of": "charged_minor"}}]},
    ]}


def main():
    at = now()
    with session_factory()() as db:
        if db.scalar(select(Provider.id).where(Provider.name == NAME)):
            print("Northwind Cloud already exists")
            return
        add = lambda row: (db.add(row), db.flush(), row)[2]
        provider = add(Provider(name=NAME, goodwill_budget={"inr": 1_500_000}))
        pid = provider.id
        if settings().stripe_secret_key:
            add(Integration(provider_id=pid, kind="stripe", secret_encrypted=encrypt(settings().stripe_secret_key)))
        customers = {n: add(Customer(provider_id=pid, name=n, email=f"billing@{n.lower().replace(' ', '')}.example.com"))
                     for n in CLIENTS}
        users = {r: add(User(provider_id=pid, email=f"{r}@northwind.example.com", role=r, password_hash=hash_password(PASSWORD),
                             customer_id=customers["Zestly Foods"].id if r == "customer" else None))
                 for r in ("admin", "finance", "viewer", "customer")}
        admin = users["admin"]
        services = {n: add(Service(provider_id=pid, name=n, description="Northwind platform service")) for n in SERVICES}
        for name, extra in SERVICES.items():
            rule = add(SlaRule(provider_id=pid, service_id=services[name].id, name=f"{name} standard SLA"))
            terms = SlaTerms.model_validate({"currency": "inr", "timezone": "Asia/Kolkata", **extra})
            version = rules.add_version(db, rule, terms, START, None, admin.id)
            rules.decide(db, pid, version.id, admin.id, True, "Matches the master services agreement")
        for name, (fee, used) in CLIENTS.items():
            share = fee * 100 // len(used)
            for s in used:
                add(Subscription(provider_id=pid, customer_id=customers[name].id, service_id=services[s].id,
                                 monthly_fee_minor=share, currency="inr", starts_on=START))
            if name in WEBHOOKS:
                c = customers[name]
                c.alert_webhook_url = f"https://hooks.{name.lower().replace(' ', '')}.example.com/breachback"
                c.alert_secret_encrypted = encrypt("bbwh_demo_" + name.lower().replace(" ", ""))
        db.commit()

        ist = timedelta(hours=5, minutes=30)
        for service, days, hour, minutes, note, message in OUTAGES:
            day = (at - timedelta(days=days)).date()
            began = datetime(day.year, day.month, day.day, hour, random.randint(0, 50), tzinfo=UTC) - ist
            incident = add(Incident(provider_id=pid, service_id=services[service].id, status="resolved", started_at=began,
                                    ended_at=began + timedelta(minutes=minutes), source="probe", summary=note,
                                    client_message=message))
            add_event(db, incident, None, note, None, {"source": "probe"})
            for kind in ("incident_confirmed", "incident_resolved"):
                alerts.queue(db, incident, kind)
            db.commit()
            evaluation.evaluate_incident(db, pid, incident.id, admin.id)
            db.commit()

        # Close past months so monthly threshold credits exist.
        this_month = at.date().replace(day=1)
        for sub_id in list(db.scalars(select(Subscription.id).where(Subscription.provider_id == pid))):
            month = date(2026, 6, 1)
            while month < this_month:
                evaluation.evaluate(db, pid, sub_id, month.year, month.month, admin.id)
                month = (month + timedelta(days=32)).replace(day=1)
        db.commit()

        # One outage still running.
        live = add(Incident(provider_id=pid, service_id=services["Notifications"].id, status="confirmed",
                            started_at=at - timedelta(minutes=22), source="probe", summary="Push gateway 5xx"))
        add_event(db, live, None, "probe failed", None, {})
        alerts.queue(db, live, "incident_confirmed")

        # Decisions: past months approved, this month left for review; one rejected.
        credits = list(db.scalars(select(CreditEntry).where(CreditEntry.provider_id == pid).order_by(CreditEntry.created_at)))
        rejected = False
        for entry in credits:
            if entry.status != "pending_approval":
                continue
            if entry.period_start >= this_month:
                continue
            if not rejected and entry.amount_minor < 20000:
                ledger.decide(db, admin, entry.id, False, "Customer confirmed it was their own network")
                rejected = True
            else:
                ledger.decide(db, admin, entry.id, True, "Checked against probe evidence")
        db.commit()

        zestly = db.scalar(select(Subscription).where(Subscription.customer_id == customers["Zestly Foods"].id))
        urban = db.scalar(select(Subscription).where(Subscription.customer_id == customers["UrbanRide"].id))
        recent = db.scalar(select(Incident).where(Incident.provider_id == pid, Incident.status.in_(("resolved", "evaluated")))
                           .order_by(Incident.started_at.desc()))
        gift = ledger.create_goodwill(db, users["finance"], zestly.id, 500_000, "Sorry for the checkout disruption during your sale",
                                      None, "mentor-demo-1")
        ledger.decide(db, admin, gift.id, True, "Key account")
        ledger.create_goodwill(db, users["finance"], urban.id, 250_000, "For the notification delays this week",
                               recent.id if recent.service_id == urban.service_id else None, "mentor-demo-2")
        db.commit()

        # Delivery history: webhook clients mostly delivered, one failure to chase.
        for i, alert in enumerate(db.scalars(select(ClientAlert).where(ClientAlert.provider_id == pid,
                                                                       ClientAlert.status == "pending"))):
            failed = i == 3
            alert.status, alert.attempts, alert.next_attempt_at = ("failed", 8, None) if failed else ("sent", 1, None)
            alert.sent_at = None if failed else alert.created_at
            alert.last_error = "HTTP 503" if failed else None
        # Paid invoices for past months.
        for name, (fee, _) in CLIENTS.items():
            month = date(2026, 7, 1)
            n = 0
            while month < this_month:
                n += 1
                add(Payment(provider_id=pid, customer_id=customers[name].id,
                            stripe_invoice_id=f"in_demo_{name.split()[0].lower()}_{month:%Y%m}", currency="inr",
                            amount_paid_minor=fee * 100, paid_at=datetime(month.year, month.month, 5, 6, 0, tzinfo=UTC)))
                month = (month + timedelta(days=32)).replace(day=1)
        db.commit()

        # Marketplace: a ride policy and a dozen bookings.
        policy = add(Policy(provider_id=pid, name="Ride cancellations"))
        version = policies.add_version(db, policy, PolicyTerms.model_validate(ride_policy()),
                                       datetime(2026, 7, 1, tzinfo=UTC), admin.id)
        policies.decide_version(db, pid, version.id, admin.id, True, "Matches the published rider terms")
        db.commit()
        for i, (event_type, facts) in enumerate(RIDE_EVENTS):
            body = {"policy_id": policy.id, "external_id": f"TRIP-{48210 + i * 37}", "event_type": event_type,
                    "occurred_at": at - timedelta(hours=60 - i * 4), "facts": facts,
                    "parties": {"rider": f"R-{1100 + i * 13}", "driver": f"D-{700 + i * 7}"}, "evidence": []}
            policies.record_event(db, admin, body)
        db.commit()
        pending = [e for e in db.scalars(select(MarketplaceEvent).where(MarketplaceEvent.provider_id == pid))]
        print(f"Northwind Cloud seeded: {len(CLIENTS)} clients, {len(OUTAGES) + 1} incidents, "
              f"{len(credits)} credits, {len(pending)} ride events. Sign in as admin@northwind.example.com / {PASSWORD}")


if __name__ == "__main__":
    main()
