import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator

from ..engine.terms import SlaTerms

Id = uuid.UUID
Role = Literal["admin", "finance", "viewer", "customer"]
IncidentStatus = Literal["detected", "verifying", "confirmed", "resolved", "evaluated", "dismissed"]
CreditStatus = Literal["pending_approval", "approved", "applied", "rejected", "superseded", "settlement_failed", "expired"]


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Login(In):
    email: str
    password: str


class Token(Out):
    access_token: str
    token_type: str = "bearer"
    role: Role


class UserIn(In):
    email: EmailStr
    password: str = Field(min_length=10)
    role: Role
    customer_id: Id | None = None


class UserOut(Out):
    id: Id
    provider_id: Id
    email: str
    role: Role
    customer_id: Id | None


class ServiceIn(In):
    name: str = Field(min_length=1, max_length=200)
    description: str = ""
    components: list[str] = []


class ComponentOut(Out):
    id: Id
    name: str
    region: str | None


class ServiceOut(Out):
    id: Id
    name: str
    description: str
    components: list[ComponentOut] = []


class EndpointIn(In):
    url: str
    component_id: Id | None = None
    method: Literal["GET", "HEAD", "POST"] = "GET"
    expected_status: int = Field(200, ge=100, le=599)
    expected_body: str | None = None
    interval_seconds: int = Field(60, ge=5, le=86400)
    timeout_ms: int = Field(5000, ge=100, le=60000)
    headers: dict[str, str] | None = None
    probe_source: str = "default"
    failure_threshold: int = Field(3, ge=1, le=20)
    recovery_threshold: int = Field(2, ge=1, le=20)


class EndpointOut(Out):
    id: Id
    service_id: Id
    component_id: Id | None
    url: str
    method: str
    expected_status: int
    interval_seconds: int
    timeout_ms: int
    failure_threshold: int
    recovery_threshold: int
    probe_source: str
    active: bool
    health: Literal["unknown", "healthy", "unhealthy"]
    last_probed_at: datetime | None
    has_headers: bool = False


class ProbeOut(Out):
    id: Id
    endpoint_id: Id
    probed_at: datetime
    outcome: Literal["success", "failure", "monitor_error"]
    status_code: int | None
    latency_ms: int | None
    source: str
    evidence: dict


class MaintenanceIn(In):
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    announced_at: AwareDatetime | None = None  # defaults to now
    description: str = ""


class MaintenanceOut(Out):
    id: Id
    service_id: Id
    starts_at: datetime
    ends_at: datetime
    announced_at: datetime
    description: str


class IncidentIn(In):
    service_id: Id
    component_id: Id | None = None
    started_at: AwareDatetime
    ended_at: AwareDatetime | None = None
    note: str = Field(min_length=3)
    client_message: str | None = Field(None, max_length=2000)

    @model_validator(mode="after")
    def ordered(self):
        if self.ended_at and self.ended_at <= self.started_at:
            raise ValueError("ended_at must be after started_at")
        return self


class VerifyIn(In):
    decision: Literal["confirm", "dismiss"]
    note: str = ""
    client_message: str | None = Field(None, max_length=2000)


class ResolveIn(In):
    ended_at: AwareDatetime | None = None
    note: str = ""
    client_message: str | None = Field(None, max_length=2000)


class IncidentEventOut(Out):
    from_status: str | None
    to_status: str
    actor_user_id: Id | None
    note: str
    evidence: dict
    created_at: datetime


class IncidentOut(Out):
    id: Id
    service_id: Id
    component_id: Id | None
    status: IncidentStatus
    started_at: datetime
    ended_at: datetime | None
    source: str
    summary: str  # internal note
    client_message: str = ""


class IncidentDetail(IncidentOut):
    events: list[IncidentEventOut]


class CustomerIn(In):
    name: str
    email: EmailStr
    stripe_customer_id: str | None = None


class CustomerOut(Out):
    id: Id
    name: str
    email: str
    stripe_customer_id: str | None
    alert_webhook_configured: bool = False


class SubscriptionIn(In):
    customer_id: Id
    service_id: Id
    component_id: Id | None = None
    monthly_fee_minor: int = Field(ge=0)
    currency: str = Field(pattern=r"^[a-z]{3}$")
    starts_on: date
    ends_on: date | None = None
    stripe_subscription_id: str | None = None


class SubscriptionOut(Out):
    id: Id
    customer_id: Id
    service_id: Id
    component_id: Id | None
    monthly_fee_minor: int
    currency: str
    starts_on: date
    ends_on: date | None
    stripe_subscription_id: str | None


class ContractVersionOut(Out):
    id: Id
    version: int
    filename: str | None
    media_type: str | None
    sha256: str | None
    extraction_status: Literal["none", "completed", "failed"]
    created_at: datetime


class ContractOut(Out):
    id: Id
    service_id: Id
    customer_id: Id | None
    title: str
    versions: list[ContractVersionOut] = []


class ExtractionOut(Out):
    contract_version_id: Id
    status: Literal["none", "completed", "failed"]
    extraction: dict | None


class RuleIn(In):
    service_id: Id
    customer_id: Id | None = None
    name: str
    terms: SlaTerms
    effective_from: date
    contract_version_id: Id | None = None


class RuleVersionIn(In):
    terms: SlaTerms
    effective_from: date
    contract_version_id: Id | None = None


class Decision(In):
    decision: Literal["approve", "reject"] = "approve"
    note: str = ""
    version_id: Id | None = None


class RuleVersionOut(Out):
    id: Id
    rule_id: Id
    version: int
    status: Literal["draft", "approved", "rejected"]
    effective_from: date
    contract_version_id: Id | None
    terms: dict
    approved_by: Id | None
    approved_at: datetime | None


class RuleOut(Out):
    id: Id
    service_id: Id
    customer_id: Id | None
    name: str
    versions: list[RuleVersionOut] = []


class CreditOut(Out):
    id: Id
    customer_id: Id
    subscription_id: Id
    service_id: Id
    incident_id: Id | None
    rule_version_id: Id | None
    kind: Literal["sla", "goodwill"] = "sla"
    entry_type: Literal["credit", "adjustment", "reversal"]
    reverses_id: Id | None
    currency: str
    amount_minor: int
    status: CreditStatus
    period_start: date
    claim_required: bool
    claim_deadline: datetime | None
    claimed_at: datetime | None
    expires_at: datetime | None
    created_at: datetime
    approved_at: datetime | None
    applied_at: datetime | None
    batch_id: Id | None


class CreditDetail(CreditOut):
    snapshot: dict
    incident_ids: list[Id]
    stripe_invoice_id: str | None = None
    stripe_object_id: str | None = None


class Note(In):
    note: str = ""


class SettleIn(In):
    customer_id: Id | None = None


class BatchOut(Out):
    id: Id
    customer_id: Id
    currency: str
    amount_minor: int
    mechanism: Literal["invoice_item", "credit_note"]
    status: Literal["processing", "applied", "failed", "voided"]
    stripe_invoice_id: str | None
    stripe_object_id: str | None
    attempts: int
    error: str | None
    created_at: datetime
    applied_at: datetime | None


class SettleOut(Out):
    batches: list[BatchOut]
    skipped: list[dict]


class PeriodIn(In):
    year: int = Field(ge=2000, le=2100)
    month: int = Field(ge=1, le=12)


class EvaluationOut(Out):
    subscription_id: Id
    status: Literal["created", "unchanged", "period_open", "no_rule", "preview", "error"]
    credit_id: Id | None = None
    amount_minor: int | None = None
    breakdown: dict | None = None
    error: str | None = None


class StripeConnect(In):
    secret_key: str
    webhook_secret: str | None = None


class IntegrationOut(Out):
    kind: str
    account_id: str | None
    webhook_configured: bool


class NotificationOut(Out):
    id: Id
    customer_id: Id | None
    kind: str
    message: str
    created_at: datetime
    read_at: datetime | None


class AuditOut(Out):
    actor_user_id: Id | None
    action: str
    entity_type: str
    entity_id: Id
    detail: dict
    created_at: datetime


class PortalService(Out):
    service_id: Id
    name: str
    status: Literal["operational", "disrupted"]


class PortalCredit(Out):
    id: Id
    service_id: Id
    currency: str
    amount_minor: int
    status: CreditStatus
    period_start: date
    created_at: datetime
    applied_at: datetime | None
    explanation: dict
    kind: Literal["sla", "goodwill"] = "sla"


Currency = Annotated[str, StringConstraints(pattern=r"^[a-z]{3}$")]
AlertKind = Literal["incident_confirmed", "incident_resolved"]


class SettingsIn(In):
    shadow_mode: bool | None = None
    goodwill_budget: dict[Currency, Annotated[int, Field(ge=0)]] | None = None


class SettingsOut(Out):
    name: str
    shadow_mode: bool
    goodwill_budget: dict[str, int]


class AlertWebhookIn(In):
    url: str | None = Field(None, max_length=2000)


class AlertWebhookOut(Out):
    url: str | None
    signing_secret: str | None


class ClientAlertOut(Out):
    id: Id
    customer_id: Id
    incident_id: Id
    kind: AlertKind
    status: Literal["pending", "sent", "failed", "not_configured", "suppressed"]
    attempts: int
    last_error: str | None
    payload: dict
    created_at: datetime
    sent_at: datetime | None


class PortalAlert(Out):
    id: Id
    incident_id: Id
    kind: AlertKind
    message: str
    created_at: datetime


class PortalIncident(Out):
    id: Id
    service_id: Id
    component_id: Id | None
    status: IncidentStatus
    started_at: datetime
    ended_at: datetime | None
    source: str
    summary: str  # client-facing


class ClientMessageIn(In):
    message: str = Field(max_length=2000)


class GoodwillIn(In):
    subscription_id: Id
    amount_minor: int = Field(gt=0)
    note: str = Field(min_length=3, max_length=2000)
    incident_id: Id | None = None
    idempotency_key: str | None = Field(None, max_length=100)


class ImpactClient(Out):
    customer_id: Id
    customer_name: str
    subscription_id: Id
    currency: str
    monthly_fee_minor: int
    annual_revenue_minor: int
    estimated_period_credit_minor: int | None
    estimate_status: str | None
    credit_recorded_minor: int
    goodwill_minor: int
    alert_status: str | None


class ImpactTotal(Out):
    currency: str
    clients: int
    annual_revenue_minor: int
    estimated_period_credit_minor: int
    credit_recorded_minor: int
    goodwill_minor: int


class ImpactOut(Out):
    incident_id: Id
    status: IncidentStatus
    started_at: datetime
    ended_at: datetime | None
    clients: list[ImpactClient]
    totals: list[ImpactTotal]
