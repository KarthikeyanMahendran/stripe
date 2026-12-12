import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import not_found
from ..models import AuditLog, Notification


def owned(db: Session, model, provider_id: uuid.UUID, row_id: uuid.UUID, lock: bool = False):
    """The only way to load a row by id: always scoped to the provider."""
    query = select(model).where(model.provider_id == provider_id, model.id == row_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    row = db.scalar(query)
    if row is None:
        raise not_found(model.__name__)
    return row


def audit(db: Session, provider_id, actor_id, action: str, entity, detail: dict | None = None):
    db.add(AuditLog(provider_id=provider_id, actor_user_id=actor_id, action=action,
                    entity_type=entity.__tablename__, entity_id=entity.id, detail=detail or {}))


def notify(db: Session, provider_id, kind: str, message: str, customer_id=None):
    db.add(Notification(provider_id=provider_id, kind=kind, message=message, customer_id=customer_id))
