import calendar
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..engine.terms import SlaTerms
from ..errors import conflict, invalid
from ..models import Approval, ContractVersion, Contract, CreditEntry, SlaRule, SlaRuleVersion, Subscription, now
from .common import audit, owned


def add_version(db: Session, rule: SlaRule, terms: SlaTerms, effective_from: date, contract_version_id, actor_id) -> SlaRuleVersion:
    if effective_from.day != 1:
        raise invalid("effective_from", "effective_from must be the first day of a month")
    if contract_version_id:
        source = owned(db, ContractVersion, rule.provider_id, contract_version_id)
        contract = owned(db, Contract, rule.provider_id, source.contract_id)
        if (contract.service_id, contract.customer_id) != (rule.service_id, rule.customer_id):
            raise invalid("contract_scope", "contract version belongs to another service or customer")
    owned(db, SlaRule, rule.provider_id, rule.id, lock=True)
    latest = db.scalar(select(func.max(SlaRuleVersion.version)).where(SlaRuleVersion.rule_id == rule.id)) or 0
    version = SlaRuleVersion(provider_id=rule.provider_id, rule_id=rule.id, version=latest + 1,
                             contract_version_id=contract_version_id, terms=terms.model_dump(mode="json"),
                             effective_from=effective_from)
    db.add(version)
    db.flush()
    audit(db, rule.provider_id, actor_id, "rule_version.created", version, {"terms": version.terms})
    return version


def decide(db: Session, provider_id, version_id, actor_id, approve: bool, note: str = "") -> SlaRuleVersion:
    version = owned(db, SlaRuleVersion, provider_id, version_id, lock=True)
    if version.status != "draft":
        raise conflict("not_draft", f"version is already {version.status}")
    rule = owned(db, SlaRule, provider_id, version.rule_id, lock=True)
    if approve:
        _check_history(db, rule, version)
    version.status = "approved" if approve else "rejected"
    version.approved_by = actor_id
    version.approved_at = now()
    db.add(Approval(provider_id=provider_id, subject_type="sla_rule_version", subject_id=version.id,
                    decision=version.status, actor_user_id=actor_id, note=note))
    audit(db, provider_id, actor_id, f"rule_version.{version.status}", version, {"note": note})
    return version


def _check_history(db, rule, version):
    """An approval must never change which terms apply to already-credited periods."""
    previous = db.scalar(select(func.max(SlaRuleVersion.effective_from)).where(
        SlaRuleVersion.rule_id == rule.id, SlaRuleVersion.status == "approved"))
    if previous and version.effective_from <= previous:
        raise conflict("effective_from", f"must be later than the approved version effective {previous}")
    query = select(func.count()).select_from(CreditEntry).join(Subscription, Subscription.id == CreditEntry.subscription_id).where(
        CreditEntry.provider_id == rule.provider_id, CreditEntry.service_id == rule.service_id,
        CreditEntry.period_start >= version.effective_from)
    if rule.customer_id:
        query = query.where(Subscription.customer_id == rule.customer_id)
    if db.scalar(query):
        raise conflict("period_already_credited", "credits already exist for periods on or after this date")


def resolve(db: Session, subscription: Subscription, year: int, month: int) -> SlaRuleVersion | None:
    """Customer-specific rule first, then the standard rule."""
    last_day = date(year, month, calendar.monthrange(year, month)[1])
    for customer_id in (subscription.customer_id, None):
        version = db.scalar(
            select(SlaRuleVersion).join(SlaRule, SlaRule.id == SlaRuleVersion.rule_id).where(
                SlaRule.provider_id == subscription.provider_id, SlaRule.service_id == subscription.service_id,
                SlaRule.customer_id == customer_id, SlaRuleVersion.status == "approved",
                SlaRuleVersion.effective_from <= last_day,
            ).order_by(SlaRuleVersion.effective_from.desc()).limit(1))
        if version:
            return version
    return None
