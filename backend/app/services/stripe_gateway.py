"""All Stripe calls for customer compensation live here."""
from dataclasses import dataclass

import stripe


class Transient(Exception):
    pass


class Permanent(Exception):
    pass


@dataclass
class Target:
    mechanism: str  # invoice_item | credit_note
    invoice_id: str | None = None


def _call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except (stripe.APIConnectionError, stripe.RateLimitError, stripe.APIError, stripe.IdempotencyError) as error:
        raise Transient(str(error)) from error
    except stripe.StripeError as error:
        raise Permanent(error.user_message or str(error)) from error


class StripeGateway:
    def __init__(self, secret_key: str):
        self.client = stripe.StripeClient(secret_key).v1

    def check(self):
        _call(self.client.customers.list, {"limit": 1})

    def list_invoices(self, customer: str) -> list[dict]:
        keys = ("id", "number", "status", "currency", "total", "amount_due", "amount_remaining", "hosted_invoice_url")
        found = _call(self.client.invoices.list, {"customer": customer, "limit": 30}).data
        return [{k: getattr(i, k, None) for k in keys} for i in found]

    def get_invoice(self, invoice_id: str) -> dict:
        invoice = _call(self.client.invoices.retrieve, invoice_id)
        subscription = getattr(invoice, "subscription", None)
        paid_at = getattr(getattr(invoice, "status_transitions", None), "paid_at", None)
        return {"id": invoice.id, "customer": invoice.customer, "status": invoice.status, "currency": invoice.currency,
                "amount_paid": invoice.amount_paid, "paid_at": paid_at,
                "subscription": subscription if isinstance(subscription, str) or subscription is None else subscription.id}

    def _invoices(self, customer, currency, subscription, status):
        params = {"customer": customer, "status": status, "limit": 20}
        if subscription:
            params["subscription"] = subscription
        found = _call(self.client.invoices.list, params).data
        return [i for i in found if i.currency == currency]

    def find_target(self, customer: str, currency: str, subscription: str | None, amount: int) -> Target:
        drafts = self._invoices(customer, currency, subscription, "draft")
        if drafts:
            return Target("invoice_item", drafts[0].id)
        for invoice in self._invoices(customer, currency, subscription, "open"):
            if invoice.amount_remaining >= amount:
                return Target("credit_note", invoice.id)
        return Target("invoice_item")  # carried to the next invoice

    def find_existing(self, batch, customer: str) -> str | None:
        """Survives the 24h life of Stripe idempotency keys."""
        tag = str(batch.id)
        if batch.mechanism == "credit_note":
            found = _call(self.client.credit_notes.list, {"invoice": batch.stripe_invoice_id, "limit": 100})
        else:
            found = _call(self.client.invoice_items.list, {"customer": customer, "limit": 100})
        for item in found.auto_paging_iter():
            if item.metadata and item.metadata.to_dict().get("breachback_batch") == tag:
                return item.id
        return None

    def create(self, batch, customer: str, description: str, key: str) -> str:
        options = {"idempotency_key": key}
        metadata = {"breachback_batch": str(batch.id)}
        if batch.mechanism == "credit_note":
            params = {"invoice": batch.stripe_invoice_id, "amount": batch.amount_minor,
                      "memo": description, "metadata": metadata}
            return _call(self.client.credit_notes.create, params, options).id
        params = {"customer": customer, "amount": -batch.amount_minor, "currency": batch.currency,
                  "description": description, "metadata": metadata}
        if batch.stripe_invoice_id:
            params["invoice"] = batch.stripe_invoice_id
        elif batch.stripe_subscription_id:
            params["subscription"] = batch.stripe_subscription_id
        return _call(self.client.invoice_items.create, params, options).id

    def state(self, batch) -> tuple[bool, str | None]:
        """(still in force, invoice id)."""
        try:
            if batch.mechanism == "credit_note":
                note = self.client.credit_notes.retrieve(batch.stripe_object_id)
                return note.status != "void", batch.stripe_invoice_id
            item = self.client.invoice_items.retrieve(batch.stripe_object_id)
            invoice_id = item.invoice if isinstance(item.invoice, str) or item.invoice is None else item.invoice.id
            if invoice_id and self.client.invoices.retrieve(invoice_id).status == "void":
                return False, invoice_id
            return True, invoice_id
        except stripe.InvalidRequestError as error:
            if error.code == "resource_missing":
                return False, batch.stripe_invoice_id
            raise Permanent(str(error)) from error
        except stripe.StripeError as error:
            raise Transient(str(error)) from error
