import hashlib

from fastapi import APIRouter, File, Form, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import undefer

from ..errors import DomainError, conflict, invalid
from ..models import Contract, ContractVersion, Customer, Service, SlaRule, SlaRuleVersion
from ..services import extraction, rules
from ..services.common import audit, owned
from .deps import DB, Admin, Staff
from .schemas import ContractOut, Decision, ExtractionOut, Id, RuleIn, RuleOut, RuleVersionIn, RuleVersionOut

router = APIRouter(prefix="/api")
MAX_BYTES = 10 * 1024 * 1024
TYPES = {".pdf": extraction.PDF, ".docx": extraction.DOCX, ".txt": extraction.TEXT}


def _contract_out(db, contract) -> ContractOut:
    versions = list(db.scalars(select(ContractVersion).where(
        ContractVersion.provider_id == contract.provider_id, ContractVersion.contract_id == contract.id)
        .order_by(ContractVersion.version)))
    return ContractOut.model_validate({"id": contract.id, "service_id": contract.service_id, "title": contract.title,
                                       "customer_id": contract.customer_id, "versions": versions}, from_attributes=True)


@router.post("/contracts", response_model=ContractOut, status_code=201, tags=["contracts"])
def create_contract(db: DB, user: Admin, title: str = Form(), service_id: Id = Form(), customer_id: Id | None = Form(None),
                    contract_id: Id | None = Form(None), file: UploadFile | None = File(None)):
    """Multipart. Pass contract_id to add an amendment. Omit file for manual entry."""
    owned(db, Service, user.provider_id, service_id)
    if customer_id:
        owned(db, Customer, user.provider_id, customer_id)
    if contract_id:
        contract = owned(db, Contract, user.provider_id, contract_id, lock=True)
        if (contract.service_id, contract.customer_id) != (service_id, customer_id):
            raise invalid("contract_scope", "amendments keep the same service and customer")
    else:
        contract = Contract(provider_id=user.provider_id, service_id=service_id, customer_id=customer_id, title=title)
        db.add(contract)
        db.flush()
    latest = db.scalar(select(func.max(ContractVersion.version)).where(ContractVersion.contract_id == contract.id)) or 0
    version = ContractVersion(provider_id=user.provider_id, contract_id=contract.id, version=latest + 1)
    if file:
        suffix = "." + (file.filename or "").rsplit(".", 1)[-1].lower()
        if suffix not in TYPES:
            raise invalid("file_type", "upload a PDF, DOCX or TXT file")
        data = file.file.read(MAX_BYTES + 1)
        if not data or len(data) > MAX_BYTES:
            raise invalid("file_size", "file must be between 1 byte and 10 MB")
        version.filename, version.media_type, version.content = file.filename, TYPES[suffix], data
        version.sha256 = hashlib.sha256(data).hexdigest()
    db.add(version)
    db.flush()
    audit(db, user.provider_id, user.id, "contract_version.created", version, {"sha256": version.sha256})
    db.commit()
    return _contract_out(db, contract)


@router.get("/contracts", response_model=list[ContractOut], tags=["contracts"])
def list_contracts(db: DB, user: Staff):
    rows = db.scalars(select(Contract).where(Contract.provider_id == user.provider_id).order_by(Contract.created_at))
    return [_contract_out(db, c) for c in rows]


def _latest_version(db, user, contract_id) -> ContractVersion:
    owned(db, Contract, user.provider_id, contract_id)
    return db.scalar(select(ContractVersion).options(undefer(ContractVersion.content)).where(
        ContractVersion.provider_id == user.provider_id, ContractVersion.contract_id == contract_id)
        .order_by(ContractVersion.version.desc()).limit(1))


def _extraction_out(version) -> ExtractionOut:
    return ExtractionOut(contract_version_id=version.id, status=version.extraction_status, extraction=version.extraction)


@router.post("/contracts/{contract_id}/extract", response_model=ExtractionOut, tags=["contracts"])
def extract_contract(contract_id: Id, db: DB, user: Admin):
    """Proposes terms for the latest version. Nothing is activated."""
    version = _latest_version(db, user, contract_id)
    if not version.content:
        raise conflict("no_document", "the latest version has no uploaded document")
    data, media_type = version.content, version.media_type
    db.commit()  # no transaction open during the model call
    try:
        proposal = extraction.extract(data, media_type)
    except DomainError:
        version.extraction_status = "failed"
        db.commit()
        raise
    version.extraction, version.extraction_status = proposal, "completed"
    audit(db, user.provider_id, user.id, "contract.extracted", version, {"model": proposal["model"]})
    db.commit()
    return _extraction_out(version)


@router.get("/contracts/{contract_id}/extraction", response_model=ExtractionOut, tags=["contracts"])
def get_extraction(contract_id: Id, db: DB, user: Staff):
    return _extraction_out(_latest_version(db, user, contract_id))


def _rule_out(db, rule) -> RuleOut:
    versions = list(db.scalars(select(SlaRuleVersion).where(
        SlaRuleVersion.provider_id == rule.provider_id, SlaRuleVersion.rule_id == rule.id)
        .order_by(SlaRuleVersion.version)))
    return RuleOut.model_validate({"id": rule.id, "service_id": rule.service_id, "customer_id": rule.customer_id,
                                   "name": rule.name, "versions": versions}, from_attributes=True)


@router.post("/sla-rules", response_model=RuleOut, status_code=201, tags=["sla"])
def create_rule(body: RuleIn, db: DB, user: Admin):
    owned(db, Service, user.provider_id, body.service_id)
    if body.customer_id:
        owned(db, Customer, user.provider_id, body.customer_id)
    if db.scalar(select(SlaRule.id).where(SlaRule.provider_id == user.provider_id, SlaRule.service_id == body.service_id,
                                          SlaRule.customer_id == body.customer_id)):
        raise conflict("rule_exists", "this scope already has a rule; add a new version to it")
    rule = SlaRule(provider_id=user.provider_id, service_id=body.service_id, customer_id=body.customer_id, name=body.name)
    db.add(rule)
    db.flush()
    rules.add_version(db, rule, body.terms, body.effective_from, body.contract_version_id, user.id)
    db.commit()
    return _rule_out(db, rule)


@router.get("/sla-rules", response_model=list[RuleOut], tags=["sla"])
def list_rules(db: DB, user: Staff, service_id: Id | None = None):
    query = select(SlaRule).where(SlaRule.provider_id == user.provider_id)
    if service_id:
        query = query.where(SlaRule.service_id == service_id)
    return [_rule_out(db, r) for r in db.scalars(query.order_by(SlaRule.name))]


@router.post("/sla-rules/{rule_id}/versions", response_model=RuleVersionOut, status_code=201, tags=["sla"])
def create_version(rule_id: Id, body: RuleVersionIn, db: DB, user: Admin):
    rule = owned(db, SlaRule, user.provider_id, rule_id)
    version = rules.add_version(db, rule, body.terms, body.effective_from, body.contract_version_id, user.id)
    db.commit()
    return version


@router.post("/sla-rules/{rule_id}/approve", response_model=RuleVersionOut, tags=["sla"])
def approve_rule(rule_id: Id, body: Decision, db: DB, user: Admin):
    """Approves or rejects a draft; the latest draft unless version_id is given."""
    rule = owned(db, SlaRule, user.provider_id, rule_id)
    query = select(SlaRuleVersion.id).where(SlaRuleVersion.provider_id == user.provider_id,
                                            SlaRuleVersion.rule_id == rule.id)
    if body.version_id:
        query = query.where(SlaRuleVersion.id == body.version_id)
    else:
        query = query.where(SlaRuleVersion.status == "draft").order_by(SlaRuleVersion.version.desc())
    version_id = db.scalar(query.limit(1))
    if version_id is None:
        raise conflict("no_draft", "there is no draft version to decide")
    version = rules.decide(db, user.provider_id, version_id, user.id, body.decision == "approve", body.note)
    db.commit()
    return version
