from typing import Literal

from fastapi import APIRouter
from sqlalchemy import select

from ..errors import DomainError
from ..models import CreditEntry, CreditIncident, Customer, SettlementBatch, Subscription
from ..services import evaluation, ledger, settlement
from ..services.common import owned
from .deps import DB, Finance, Limit, Month, Staff, Year
from .schemas import (BatchOut, CreditDetail, CreditOut, CreditStatus, EvaluationOut, GoodwillIn, Id, Note, PeriodIn, SettleIn, SettleOut)

router = APIRouter(prefix="/api")


def _list(db, provider_id, status=None, customer_id=None, limit=200, kind=None):
    query = select(CreditEntry).where(CreditEntry.provider_id == provider_id)
    if kind:
        query = query.where(CreditEntry.kind == kind)
    if status:
        query = query.where(CreditEntry.status == status)
    if customer_id:
        query = query.where(CreditEntry.customer_id == customer_id)
    return list(db.scalars(query.order_by(CreditEntry.created_at.desc()).limit(limit)))


@router.get("/credits", response_model=list[CreditOut], tags=["credits"])
def list_credits(db: DB, user: Staff, status: CreditStatus | None = None, customer_id: Id | None = None,
                 limit: Limit = 200, kind: Literal["sla", "goodwill"] | None = None):
    return _list(db, user.provider_id, status, customer_id, limit, kind)


@router.get("/customers/{customer_id}/credits", response_model=list[CreditOut], tags=["credits"])
def customer_credits(customer_id: Id, db: DB, user: Staff):
    owned(db, Customer, user.provider_id, customer_id)
    return _list(db, user.provider_id, customer_id=customer_id)


@router.get("/credits/{credit_id}", response_model=CreditDetail, tags=["credits"])
def get_credit(credit_id: Id, db: DB, user: Staff):
    entry = owned(db, CreditEntry, user.provider_id, credit_id)
    batch = owned(db, SettlementBatch, user.provider_id, entry.batch_id) if entry.batch_id else None
    incident_ids = list(db.scalars(select(CreditIncident.incident_id).where(CreditIncident.credit_id == entry.id)))
    base = CreditOut.model_validate(entry).model_dump()
    return CreditDetail(**base, snapshot=entry.snapshot, incident_ids=incident_ids,
                        stripe_invoice_id=batch.stripe_invoice_id if batch else None,
                        stripe_object_id=batch.stripe_object_id if batch else None)


@router.post("/credits/settle", response_model=SettleOut, tags=["credits"])
def settle(body: SettleIn, db: DB, user: Finance):
    gateway = settlement.gateway_for(db, user.provider_id)
    batches, skipped = settlement.settle(db, user.provider_id, gateway, user.id, body.customer_id)
    db.commit()
    return SettleOut(batches=[BatchOut.model_validate(b) for b in batches], skipped=skipped)


@router.post("/credits/reconcile", tags=["credits"])
def reconcile(db: DB, user: Finance) -> dict:
    return settlement.reconcile(db, user.provider_id, settlement.gateway_for(db, user.provider_id))


@router.get("/settlements", response_model=list[BatchOut], tags=["credits"])
def list_settlements(db: DB, user: Staff):
    return list(db.scalars(select(SettlementBatch).where(SettlementBatch.provider_id == user.provider_id)
                           .order_by(SettlementBatch.created_at.desc()).limit(200)))


@router.post("/credits/{credit_id}/approve", response_model=CreditOut, tags=["credits"])
def approve(credit_id: Id, body: Note, db: DB, user: Finance):
    entry = ledger.decide(db, user, credit_id, True, body.note)
    db.commit()
    return entry


@router.post("/credits/{credit_id}/reject", response_model=CreditOut, tags=["credits"])
def reject(credit_id: Id, body: Note, db: DB, user: Finance):
    entry = ledger.decide(db, user, credit_id, False, body.note)
    db.commit()
    return entry


@router.post("/credits/{credit_id}/claim", response_model=CreditOut, tags=["credits"])
def claim(credit_id: Id, db: DB, user: Finance):
    entry = ledger.record_claim(db, user, credit_id)
    db.commit()
    return entry


@router.post("/credits/{credit_id}/reverse", response_model=CreditOut, status_code=201, tags=["credits"])
def reverse(credit_id: Id, body: Note, db: DB, user: Finance):
    entry = ledger.reverse(db, user, credit_id, body.note)
    db.commit()
    return entry


def _evaluation_out(subscription_id, e) -> EvaluationOut:
    return EvaluationOut(
        subscription_id=subscription_id, status=e.status, credit_id=e.entry.id if e.entry else None,
        amount_minor=e.result.amount_minor if e.result else None,
        breakdown=e.result.breakdown if e.result else None)


@router.get("/evaluations/preview", response_model=EvaluationOut, tags=["evaluations"])
def preview(subscription_id: Id, year: Year, month: Month, db: DB, user: Staff):
    """Estimate including open incidents. Writes nothing."""
    return _evaluation_out(subscription_id,
                           evaluation.evaluate(db, user.provider_id, subscription_id, year, month, preview=True))


@router.post("/evaluations/run", response_model=list[EvaluationOut], tags=["evaluations"])
def run_period(body: PeriodIn, db: DB, user: Finance):
    out = []
    for sub in list(db.scalars(select(Subscription).where(Subscription.provider_id == user.provider_id)
                               .order_by(Subscription.id))):
        try:
            result = evaluation.evaluate(db, user.provider_id, sub.id, body.year, body.month, user.id)
            out.append(_evaluation_out(sub.id, result))
            db.commit()
        except DomainError as error:
            db.rollback()
            out.append(EvaluationOut(subscription_id=sub.id, status="error", error=error.message))
    return out


@router.post("/goodwill", response_model=CreditOut, status_code=201, tags=["credits"])
def create_goodwill(body: GoodwillIn, db: DB, user: Finance):
    """Optional credit beyond the contract, within the monthly budget. Approved like any credit."""
    entry = ledger.create_goodwill(db, user, body.subscription_id, body.amount_minor, body.note,
                                   body.incident_id, body.idempotency_key)
    db.commit()
    return entry
