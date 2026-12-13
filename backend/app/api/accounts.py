from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select

from ..errors import DomainError, conflict, invalid
from ..models import AuditLog, Component, Customer, Notification, Payment, Service, Subscription, User, now
from ..security import hash_password, make_token, verify_password
from ..services.common import audit, owned
from .deps import DB, Admin, Limit, Staff, current_user
from .schemas import (AuditOut, CustomerIn, CustomerOut, Id, Login, NotificationOut, SubscriptionIn, SubscriptionOut,
                      Token, UserIn, UserOut)

router = APIRouter(prefix="/api")
_DUMMY_HASH = hash_password("timing-equaliser")


@router.post("/auth/login", response_model=Token, tags=["auth"])
def login(body: Login, db: DB):
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    if not verify_password(user.password_hash if user else _DUMMY_HASH, body.password) or not user:
        raise DomainError(401, "bad_credentials", "wrong email or password")
    return Token(access_token=make_token(str(user.id)), role=user.role)


@router.get("/auth/me", response_model=UserOut, tags=["auth"])
def me(user: Annotated[User, Depends(current_user)]):
    return user


@router.post("/users", response_model=UserOut, status_code=201, tags=["auth"])
def create_user(body: UserIn, db: DB, user: Admin):
    if (body.role == "customer") != (body.customer_id is not None):
        raise invalid("customer_id", "portal users, and only portal users, need a customer_id")
    if body.customer_id:
        owned(db, Customer, user.provider_id, body.customer_id)
    email = body.email.lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise conflict("email_taken", "email already in use")
    created = User(provider_id=user.provider_id, email=email, password_hash=hash_password(body.password),
                   role=body.role, customer_id=body.customer_id)
    db.add(created)
    db.flush()
    audit(db, user.provider_id, user.id, "user.created", created, {"role": body.role})
    db.commit()
    return created


@router.post("/customers", response_model=CustomerOut, status_code=201, tags=["customers"])
def create_customer(body: CustomerIn, db: DB, user: Admin):
    customer = Customer(provider_id=user.provider_id, **body.model_dump())
    db.add(customer)
    db.flush()
    audit(db, user.provider_id, user.id, "customer.created", customer)
    db.commit()
    return customer


@router.get("/customers", response_model=list[CustomerOut], tags=["customers"])
def list_customers(db: DB, user: Staff):
    return list(db.scalars(select(Customer).where(Customer.provider_id == user.provider_id).order_by(Customer.name)))


@router.post("/subscriptions", response_model=SubscriptionOut, status_code=201, tags=["customers"])
def create_subscription(body: SubscriptionIn, db: DB, user: Admin):
    owned(db, Customer, user.provider_id, body.customer_id)
    owned(db, Service, user.provider_id, body.service_id)
    if body.component_id and owned(db, Component, user.provider_id, body.component_id).service_id != body.service_id:
        raise invalid("component", "component belongs to another service")
    sub = Subscription(provider_id=user.provider_id, **body.model_dump())
    db.add(sub)
    db.flush()
    audit(db, user.provider_id, user.id, "subscription.created", sub)
    db.commit()
    return sub


@router.get("/subscriptions", response_model=list[SubscriptionOut], tags=["customers"])
def list_subscriptions(db: DB, user: Staff, customer_id: Id | None = None):
    query = select(Subscription).where(Subscription.provider_id == user.provider_id)
    if customer_id:
        query = query.where(Subscription.customer_id == customer_id)
    return list(db.scalars(query.order_by(Subscription.created_at)))


@router.get("/notifications", response_model=list[NotificationOut], tags=["activity"])
def notifications(db: DB, user: Staff, unread: bool = False):
    query = select(Notification).where(Notification.provider_id == user.provider_id)
    if unread:
        query = query.where(Notification.read_at.is_(None))
    return list(db.scalars(query.order_by(Notification.created_at.desc()).limit(100)))


@router.post("/notifications/{notification_id}/read", response_model=NotificationOut, tags=["activity"])
def mark_read(notification_id: Id, db: DB, user: Staff):
    row = owned(db, Notification, user.provider_id, notification_id)
    row.read_at = row.read_at or now()
    db.commit()
    return row


@router.get("/audit-logs", response_model=list[AuditOut], tags=["activity"])
def audit_logs(db: DB, user: Staff, entity_id: Id | None = None, limit: Limit = 100):
    query = select(AuditLog).where(AuditLog.provider_id == user.provider_id)
    if entity_id:
        query = query.where(AuditLog.entity_id == entity_id)
    return list(db.scalars(query.order_by(AuditLog.created_at.desc()).limit(limit)))


@router.get("/payments", tags=["customers"])
def list_payments(db: DB, user: Staff, customer_id: Id | None = None, limit: Limit = 100) -> list[dict]:
    """Paid Stripe invoices, recorded from webhooks."""
    query = select(Payment).where(Payment.provider_id == user.provider_id)
    if customer_id:
        query = query.where(Payment.customer_id == customer_id)
    rows = db.scalars(query.order_by(Payment.paid_at.desc()).limit(limit))
    return [{"id": p.id, "customer_id": p.customer_id, "stripe_invoice_id": p.stripe_invoice_id,
             "stripe_subscription_id": p.stripe_subscription_id, "currency": p.currency,
             "amount_paid_minor": p.amount_paid_minor, "paid_at": p.paid_at} for p in rows]
