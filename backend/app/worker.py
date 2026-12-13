"""Probes, retries and reconciliation. Run: python -m app.worker"""
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from sqlalchemy import select

from .db import session_factory
from .errors import DomainError
from .models import Incident, Provider, Subscription, now
from .services import alerts, evaluation, monitoring, pipeline, settlement, webhooks

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("breachback")
HOUSEKEEPING_SECONDS = 300


def _safely(label, fn, *args):
    try:
        with session_factory()() as db:
            fn(db, *args)
    except Exception:
        log.exception("%s failed", label)


def _probe(db, provider_id, endpoint_id):
    outcome = pipeline.probe_endpoint(db, provider_id, endpoint_id)
    log.info("probe %s %s", endpoint_id, outcome.outcome)


def _close_periods(db, provider_id):
    """Threshold credits are due once the previous month closes."""
    previous = now().date().replace(day=1) - timedelta(days=1)
    for sub_id in list(db.scalars(select(Subscription.id).where(Subscription.provider_id == provider_id))):
        try:
            evaluation.evaluate(db, provider_id, sub_id, previous.year, previous.month)
            db.commit()
        except DomainError as error:
            db.rollback()
            log.warning("subscription %s not evaluated: %s", sub_id, error.message)
    for incident_id in list(db.scalars(select(Incident.id).where(
            Incident.provider_id == provider_id, Incident.status == "resolved"))):
        pipeline.evaluate_after_resolve(db, provider_id, incident_id)


def _reconcile(db, provider_id):
    settlement.reconcile(db, provider_id, settlement.gateway_for(db, provider_id))


def housekeeping():
    with session_factory()() as db:
        providers = list(db.scalars(select(Provider.id)))
        connected = {i.provider_id for i in webhooks.integrations(db)}
    for provider_id in providers:
        _safely("period close", _close_periods, provider_id)
        if provider_id in connected:
            _safely("reconcile", _reconcile, provider_id)
    _safely("webhook retry", webhooks.retry_failed)


def main():
    next_housekeeping = 0.0
    with ThreadPoolExecutor(max_workers=4) as pool:
        while True:
            try:
                with session_factory()() as db:
                    due = monitoring.due_endpoints(db)
                list(pool.map(lambda item: _safely("probe", _probe, *item), due))
                _safely("client alerts", alerts.deliver_due)
                if time.monotonic() >= next_housekeeping:
                    housekeeping()
                    next_housekeeping = time.monotonic() + HOUSEKEEPING_SECONDS
            except Exception:
                log.exception("worker loop failed")
            time.sleep(3)


if __name__ == "__main__":
    main()
