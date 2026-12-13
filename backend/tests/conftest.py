import os
import uuid
from datetime import UTC, date, datetime

import pytest
from cryptography.fernet import Fernet

from scripts.temp_pg import temp_postgres

os.environ.update(JWT_SECRET="test-secret-test-secret-test-secret", ENCRYPTION_KEY=Fernet.generate_key().decode(),
                  DATABASE_URL="postgresql://unused@127.0.0.1:1/unused", STRIPE_WEBHOOK_SECRET="whsec_test",
                  STRIPE_SECRET_KEY="", OPENROUTER_API_KEY="", ALLOW_PRIVATE_PROBE_TARGETS="false",
                  MONITOR_CONTROL_URL="", HIGH_VALUE_MINOR="100000")


@pytest.fixture(scope="session")
def database():
    from alembic import command
    from alembic.config import Config

    from app import config, db

    with temp_postgres() as url:
        os.environ["DATABASE_URL"] = url
        config.settings.cache_clear()
        db.engine.cache_clear()
        db.session_factory.cache_clear()
        alembic = Config("alembic.ini")
        alembic.set_main_option("sqlalchemy.url", url)
        command.upgrade(alembic, "head")
        yield db
        db.engine().dispose()


@pytest.fixture
def db(database):
    with database.session_factory()() as session:
        yield session


@pytest.fixture
def client(database):
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app)


class World:
    """One provider with a customer, service, subscription and approved rule."""

    def __init__(self, db, terms=None, fee=500_000):
        from app import models as m
        from app.engine.terms import SlaTerms
        from app.security import hash_password, make_token
        from app.services import rules

        self.db, self.m = db, m
        self.provider = self.add(m.Provider(name="p"))
        self.pid = self.provider.id
        self.customer = self.add(m.Customer(provider_id=self.pid, name="c", email="c@example.com",
                                            stripe_customer_id=f"cus_{uuid.uuid4().hex[:8]}"))
        self.users, self.headers = {}, {}
        for role in ("admin", "finance", "viewer", "customer"):
            user = self.add(m.User(provider_id=self.pid, email=f"{role}-{uuid.uuid4().hex}@example.com", role=role,
                                   password_hash=hash_password("password-123456"),
                                   customer_id=self.customer.id if role == "customer" else None))
            self.users[role] = user
            self.headers[role] = {"Authorization": f"Bearer {make_token(str(user.id))}"}
        self.service = self.add(m.Service(provider_id=self.pid, name="api"))
        self.sub = self.add(m.Subscription(provider_id=self.pid, customer_id=self.customer.id, service_id=self.service.id,
                                           monthly_fee_minor=fee, currency="usd", starts_on=date(2026, 1, 1)))
        self.rule = self.add(m.SlaRule(provider_id=self.pid, service_id=self.service.id, name="r"))
        terms = terms or {"per_minute": {"rate_minor": "100"}}
        version = rules.add_version(db, self.rule, SlaTerms.model_validate({"currency": "usd", "timezone": "UTC", **terms}),
                                    date(2026, 1, 1), None, self.users["admin"].id)
        self.version = rules.decide(db, self.pid, version.id, self.users["admin"].id, True)
        db.commit()

    def add(self, row):
        self.db.add(row)
        self.db.flush()
        return row

    def outage(self, start_minute=0, minutes=10, month=6, day=3, evaluate=True):
        from datetime import timedelta

        from app.services import evaluation

        began = datetime(2026, month, day, tzinfo=UTC) + timedelta(minutes=start_minute)
        incident = self.add(self.m.Incident(provider_id=self.pid, service_id=self.service.id, status="resolved",
                                            started_at=began, ended_at=began + timedelta(minutes=minutes), source="manual"))
        self.db.commit()
        if evaluate:
            evaluation.evaluate_incident(self.db, self.pid, incident.id)
            self.db.commit()
        return incident

    def credits(self):
        from sqlalchemy import select

        entry = self.m.CreditEntry
        return list(self.db.scalars(select(entry).where(entry.provider_id == self.pid)
                                    .order_by(entry.created_at).execution_options(populate_existing=True)))


@pytest.fixture
def world(db):
    return lambda **kw: World(db, **kw)


class FakeStripe:
    def __init__(self):
        from app.services.stripe_gateway import Target

        self.target = Target("invoice_item", "in_draft")
        self.objects, self.by_key, self.fail, self.voided = {}, {}, [], set()

    def find_target(self, customer, currency, subscription, amount):
        return self.target

    def find_existing(self, batch, customer):
        return self.objects.get(str(batch.id))

    def create(self, batch, customer, description, key):
        error = self.fail.pop(0) if self.fail else None
        if error and not getattr(error, "after_write", False):
            raise error
        object_id = self.by_key.setdefault(key, f"ii_{len(self.by_key) + 1}")
        self.objects[str(batch.id)] = object_id
        if error:
            raise error
        return object_id

    def get_invoice(self, invoice_id):
        return {"id": invoice_id, "customer": "cus_x", "status": "paid", "currency": "usd", "amount_paid": 500000,
                "paid_at": 1780000000, "subscription": None}

    def state(self, batch):
        return batch.stripe_object_id not in self.voided, batch.stripe_invoice_id


@pytest.fixture
def stripe_fake():
    return FakeStripe()
