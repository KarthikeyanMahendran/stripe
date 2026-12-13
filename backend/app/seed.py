"""Demo data. All names, rates and contracts are made up. Run: python -m app.seed"""
import os
import secrets
from datetime import date, timedelta

from sqlalchemy import select

from .config import ROOT, settings
from .db import session_factory
from .engine.terms import SlaTerms
from .models import (Component, Customer, Endpoint, Incident, Integration, Provider, Service, SlaRule, Subscription, User, now)
from .security import encrypt, hash_password
from .services import evaluation, rules
from .services.incidents import add_event
from .services.stripe_gateway import StripeGateway

PROVIDER = "Demo Provider"


def stripe_customer() -> str | None:
    key = settings().stripe_secret_key
    if not key.startswith(("sk_test_", "rk_test_")):
        return None
    client = StripeGateway(key).client
    # India accounts need a billing address on the customer.
    customer = client.customers.create({
        "name": "Acme Demo Ltd", "email": "billing@acme.example.com",
        "address": {"line1": "1 Demo Street", "city": "Chennai", "state": "TN", "postal_code": "600001", "country": "IN"},
    }, {"idempotency_key": "breachback-demo-customer"})
    return customer.id


def demo_password() -> str:
    env = ROOT / ".env"
    lines = env.read_text().splitlines()
    for line in lines:
        if line.startswith("SEED_PASSWORD=") and line.split("=", 1)[1]:
            return line.split("=", 1)[1]
    password = os.environ.get("SEED_PASSWORD") or secrets.token_urlsafe(12)
    lines = [line for line in lines if not line.startswith("SEED_PASSWORD=")]
    env.write_text("\n".join([*lines, f"SEED_PASSWORD={password}"]) + "\n")
    return password


def main():
    password = demo_password()
    with session_factory()() as db:
        if db.scalar(select(Provider.id).where(Provider.name == PROVIDER)):
            print("demo data already present")
            return
        provider = Provider(name=PROVIDER, goodwill_budget={"inr": 200_000})
        db.add(provider)
        db.flush()
        pid = provider.id

        def add(row):
            db.add(row)
            db.flush()
            return row

        customer = add(Customer(provider_id=pid, name="Acme Demo Ltd", email="billing@acme.example.com",
                                stripe_customer_id=stripe_customer()))
        users = {}
        for role in ("admin", "finance", "viewer", "customer"):
            users[role] = add(User(provider_id=pid, email=f"{role}@demo.example.com", role=role,
                                   password_hash=hash_password(password),
                                   customer_id=customer.id if role == "customer" else None))
        admin = users["admin"]

        key = settings().stripe_secret_key
        if key:
            add(Integration(provider_id=pid, kind="stripe", secret_encrypted=encrypt(key),
                            webhook_secret_encrypted=encrypt(settings().stripe_webhook_secret)
                            if settings().stripe_webhook_secret else None))

        this_month = now().date().replace(day=1)
        last_month = (this_month - timedelta(days=1)).replace(day=1)
        start = date(this_month.year, 1, 1) if last_month.year == this_month.year else last_month

        common = {"currency": "inr", "timezone": "Asia/Kolkata"}
        offers = [
            ("Demo API", "API per-minute credit", 500_000,
             {**common, "per_minute": {"rate_minor": "5000", "minute_rounding": "up"},
              "caps": {"monthly_fee_percent": "50"}}),
            ("Demo Billing", "Billing monthly uptime", 800_000,
             {**common, "uptime_commitment": "99.9",
              "threshold": {"tiers": [{"below": "99.9", "percent": "10"}, {"below": "99", "percent": "25"}]}}),
        ]
        services = {}
        for name, rule_name, fee, terms in offers:
            service = add(Service(provider_id=pid, name=name, description="Demo service"))
            services[name] = service
            add(Subscription(provider_id=pid, customer_id=customer.id, service_id=service.id, monthly_fee_minor=fee,
                             currency="inr", starts_on=start))
            rule = add(SlaRule(provider_id=pid, service_id=service.id, customer_id=None, name=rule_name))
            version = rules.add_version(db, rule, SlaTerms.model_validate(terms), start, None, admin.id)
            rules.decide(db, pid, version.id, admin.id, True, "demo approval")

        component = add(Component(provider_id=pid, service_id=services["Demo API"].id, name="api", region="ap-south-1"))
        add(Endpoint(provider_id=pid, service_id=services["Demo API"].id, component_id=component.id,
                     url="http://127.0.0.1:9100/health", interval_seconds=10, timeout_ms=2000,
                     failure_threshold=3, recovery_threshold=2))

        # One finished outage last month so the threshold rule has something to show.
        began = now().replace(year=last_month.year, month=last_month.month, day=12, hour=6, minute=0, second=0,
                              microsecond=0)
        past = add(Incident(provider_id=pid, service_id=services["Demo Billing"].id, status="resolved",
                            started_at=began, ended_at=began + timedelta(minutes=95), source="manual",
                            summary="Demo: database failover"))
        add_event(db, past, None, "seeded demo outage", admin.id)
        db.commit()
        evaluation.evaluate_incident(db, pid, past.id, admin.id)
        db.commit()
    print("seeded. Sign in as admin@demo.example.com; password is SEED_PASSWORD in .env")


if __name__ == "__main__":
    main()
