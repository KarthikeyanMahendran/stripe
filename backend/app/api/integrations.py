import json

import stripe
from fastapi import APIRouter, Request
from sqlalchemy import select

from ..config import settings
from ..errors import DomainError, invalid
from ..models import Integration
from ..security import decrypt, encrypt
from ..services import webhooks
from ..services.common import audit
from ..services.stripe_gateway import Permanent, StripeGateway, Transient
from .deps import DB, Admin, Staff
from .schemas import IntegrationOut, StripeConnect

router = APIRouter(prefix="/api")


def _out(row) -> IntegrationOut:
    return IntegrationOut(kind=row.kind, account_id=row.account_id, webhook_configured=bool(row.webhook_secret_encrypted))


@router.get("/integrations", response_model=list[IntegrationOut], tags=["integrations"])
def list_integrations(db: DB, user: Staff):
    return [_out(r) for r in db.scalars(select(Integration).where(Integration.provider_id == user.provider_id))]


@router.post("/integrations/stripe/connect", response_model=IntegrationOut, tags=["integrations"])
def connect_stripe(body: StripeConnect, db: DB, user: Admin):
    if not body.secret_key.startswith(("sk_test_", "rk_test_")):
        raise invalid("test_keys_only", "only Stripe test keys are accepted")
    try:
        StripeGateway(body.secret_key).check()
    except (Permanent, Transient) as error:
        raise invalid("stripe_rejected", str(error)) from error
    row = db.scalar(select(Integration).where(Integration.provider_id == user.provider_id, Integration.kind == "stripe"))
    if row is None:
        row = Integration(provider_id=user.provider_id, kind="stripe", secret_encrypted="")
        db.add(row)
    row.secret_encrypted = encrypt(body.secret_key)
    if body.webhook_secret:
        row.webhook_secret_encrypted = encrypt(body.webhook_secret)
    db.flush()
    audit(db, user.provider_id, user.id, "integration.stripe_connected", row)
    db.commit()
    return _out(row)


@router.post("/integrations/metronome/connect", tags=["integrations"])
def connect_metronome(user: Admin):
    raise DomainError(501, "not_implemented", "Metronome metering is not implemented")


@router.post("/webhooks/stripe", tags=["webhooks"])
async def stripe_webhook(request: Request, db: DB) -> dict:
    payload = await request.body()
    signature = request.headers.get("stripe-signature", "")
    matched = []
    for row in webhooks.integrations(db):
        secret = (decrypt(row.webhook_secret_encrypted) if row.webhook_secret_encrypted
                  else settings().stripe_webhook_secret)
        if not secret:
            continue
        try:
            stripe.WebhookSignature.verify_header(payload.decode(), signature, secret, tolerance=300)
        except (stripe.SignatureVerificationError, UnicodeDecodeError):
            continue
        matched.append(row.provider_id)
    if not matched:
        raise DomainError(400, "bad_signature", "signature verification failed")
    event = json.loads(payload)
    duplicate = True
    for provider_id in matched:
        row, is_new = webhooks.store(db, provider_id, event)
        if is_new or row.status == "failed":
            duplicate = False
            webhooks.process(db, row)
    return {"received": True, "duplicate": duplicate}
