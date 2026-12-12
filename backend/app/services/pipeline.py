"""Glue between monitoring, incidents and credit evaluation."""
import logging

from sqlalchemy.orm import Session

from ..errors import DomainError
from ..models import Endpoint
from . import evaluation, monitoring
from .common import owned

log = logging.getLogger("breachback")


def evaluate_after_resolve(db: Session, provider_id, incident_id, actor_id=None):
    """A failed evaluation leaves the incident resolved, to be retried by the worker."""
    try:
        evaluation.evaluate_incident(db, provider_id, incident_id, actor_id)
        db.commit()
    except DomainError as error:
        db.rollback()
        log.warning("evaluation of incident %s failed: %s", incident_id, error.message)


def probe_endpoint(db: Session, provider_id, endpoint_id):
    endpoint = owned(db, Endpoint, provider_id, endpoint_id)
    db.commit()  # no transaction open during the network call
    outcome = monitoring.probe(endpoint)
    incident = monitoring.record(db, provider_id, endpoint_id, outcome)
    db.commit()
    if incident is not None and incident.status == "resolved":
        evaluate_after_resolve(db, provider_id, incident.id)
    return outcome
