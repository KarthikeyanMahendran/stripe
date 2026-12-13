import uuid
from datetime import UTC, date, datetime

from sqlalchemy import BigInteger, CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, MetaData, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, declared_attr, mapped_column

SCHEMA = "breachback"


def now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    metadata = MetaData(
        schema=SCHEMA,
        naming_convention={
            "pk": "pk_%(table_name)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "fk": "fk_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "ix": "ix_%(table_name)s_%(column_0_N_name)s",
        },
    )
    type_annotation_map = {datetime: DateTime(timezone=True), dict: JSONB, list: JSONB, date: Date}


def pk() -> Mapped[uuid.UUID]:
    return mapped_column(primary_key=True, default=uuid.uuid4)


def created() -> Mapped[datetime]:
    return mapped_column(default=now)


def one_of(column: str, *values: str) -> CheckConstraint:
    return CheckConstraint(f"{column} in ({', '.join(repr(v) for v in values)})", name=column)


class Provider(Base):
    __tablename__ = "providers"
    id: Mapped[uuid.UUID] = pk()
    name: Mapped[str]
    shadow_mode: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    goodwill_budget: Mapped[dict] = mapped_column(default=dict, server_default=text("'{}'::jsonb"))  # currency: monthly minor
    created_at: Mapped[datetime] = created()


class Tenant:
    """Provider-scoped row. `refs` become composite FKs so links cannot cross tenants."""

    refs: dict[str, str] = {}
    extra: tuple = ()

    id: Mapped[uuid.UUID] = pk()
    created_at: Mapped[datetime] = created()

    @declared_attr
    def provider_id(cls) -> Mapped[uuid.UUID]:
        return mapped_column(ForeignKey(f"{SCHEMA}.providers.id"), index=True)

    @declared_attr.directive
    def __table_args__(cls):
        fks = [
            ForeignKeyConstraint(["provider_id", col], [f"{SCHEMA}.{table}.provider_id", f"{SCHEMA}.{table}.id"])
            for col, table in cls.refs.items()
        ]
        return (UniqueConstraint("provider_id", "id"), *fks, *cls.extra)


class User(Tenant, Base):
    __tablename__ = "users"
    refs = {"customer_id": "customers"}
    extra = (
        one_of("role", "admin", "finance", "viewer", "customer"),
        CheckConstraint("(role = 'customer') = (customer_id is not null)", name="portal_customer"),
    )
    email: Mapped[str] = mapped_column(unique=True)
    password_hash: Mapped[str]
    role: Mapped[str]
    customer_id: Mapped[uuid.UUID | None]


class Service(Tenant, Base):
    __tablename__ = "services"
    name: Mapped[str]
    description: Mapped[str] = mapped_column(default="")


class Component(Tenant, Base):
    __tablename__ = "components"
    refs = {"service_id": "services"}
    service_id: Mapped[uuid.UUID]
    name: Mapped[str]
    region: Mapped[str | None]


class Endpoint(Tenant, Base):
    __tablename__ = "endpoints"
    refs = {"service_id": "services", "component_id": "components"}
    extra = (one_of("health", "unknown", "healthy", "unhealthy"),)
    service_id: Mapped[uuid.UUID]
    component_id: Mapped[uuid.UUID | None]
    url: Mapped[str]
    method: Mapped[str] = mapped_column(default="GET")
    expected_status: Mapped[int] = mapped_column(default=200)
    expected_body: Mapped[str | None]
    interval_seconds: Mapped[int] = mapped_column(default=60)
    timeout_ms: Mapped[int] = mapped_column(default=5000)
    headers_encrypted: Mapped[str | None] = mapped_column(Text)
    probe_source: Mapped[str] = mapped_column(default="default")
    failure_threshold: Mapped[int] = mapped_column(default=3)
    recovery_threshold: Mapped[int] = mapped_column(default=2)
    active: Mapped[bool] = mapped_column(default=True)
    health: Mapped[str] = mapped_column(default="unknown")
    consecutive_failures: Mapped[int] = mapped_column(default=0)
    consecutive_successes: Mapped[int] = mapped_column(default=0)
    streak_started_at: Mapped[datetime | None]
    last_probed_at: Mapped[datetime | None]


class ProbeResult(Tenant, Base):
    __tablename__ = "probe_results"
    refs = {"endpoint_id": "endpoints"}
    extra = (
        UniqueConstraint("endpoint_id", "source", "probed_at"),
        one_of("outcome", "success", "failure", "monitor_error"),
    )
    endpoint_id: Mapped[uuid.UUID]
    probed_at: Mapped[datetime]
    outcome: Mapped[str]
    status_code: Mapped[int | None]
    latency_ms: Mapped[int | None]
    source: Mapped[str]
    evidence: Mapped[dict] = mapped_column(default=dict)


class Incident(Tenant, Base):
    __tablename__ = "incidents"
    refs = {"service_id": "services", "component_id": "components"}
    extra = (
        one_of("status", "detected", "verifying", "confirmed", "resolved", "evaluated", "dismissed"),
        CheckConstraint("ended_at is null or ended_at >= started_at", name="ordered"),
        # One open incident per scope.
        Index(
            "uq_incidents_open_scope",
            "service_id",
            text("coalesce(component_id, '00000000-0000-0000-0000-000000000000'::uuid)"),
            unique=True,
            postgresql_where=text("status in ('detected','verifying','confirmed')"),
        ),
    )
    service_id: Mapped[uuid.UUID]
    component_id: Mapped[uuid.UUID | None]
    status: Mapped[str]
    started_at: Mapped[datetime]
    ended_at: Mapped[datetime | None]
    source: Mapped[str] = mapped_column(default="probe")
    summary: Mapped[str] = mapped_column(default="")  # internal
    client_message: Mapped[str] = mapped_column(default="", server_default="")


class IncidentEvent(Tenant, Base):
    __tablename__ = "incident_events"
    refs = {"incident_id": "incidents"}
    incident_id: Mapped[uuid.UUID]
    from_status: Mapped[str | None]
    to_status: Mapped[str]
    actor_user_id: Mapped[uuid.UUID | None]
    note: Mapped[str] = mapped_column(default="")
    evidence: Mapped[dict] = mapped_column(default=dict)


class MaintenanceWindow(Tenant, Base):
    __tablename__ = "maintenance_windows"
    refs = {"service_id": "services"}
    extra = (CheckConstraint("ends_at > starts_at", name="ordered"),)
    service_id: Mapped[uuid.UUID]
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    announced_at: Mapped[datetime]
    description: Mapped[str] = mapped_column(default="")


class Customer(Tenant, Base):
    __tablename__ = "customers"
    name: Mapped[str]
    email: Mapped[str]
    stripe_customer_id: Mapped[str | None]
    alert_webhook_url: Mapped[str | None]
    alert_secret_encrypted: Mapped[str | None] = mapped_column(Text)

    @property
    def alert_webhook_configured(self) -> bool:
        return bool(self.alert_webhook_url)


class Subscription(Tenant, Base):
    __tablename__ = "subscriptions"
    refs = {"customer_id": "customers", "service_id": "services", "component_id": "components"}
    extra = (CheckConstraint("monthly_fee_minor >= 0", name="fee"),)
    customer_id: Mapped[uuid.UUID]
    service_id: Mapped[uuid.UUID]
    component_id: Mapped[uuid.UUID | None]
    monthly_fee_minor: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    starts_on: Mapped[date]
    ends_on: Mapped[date | None]
    stripe_subscription_id: Mapped[str | None]


class Contract(Tenant, Base):
    __tablename__ = "contracts"
    refs = {"service_id": "services", "customer_id": "customers"}
    service_id: Mapped[uuid.UUID]
    customer_id: Mapped[uuid.UUID | None]
    title: Mapped[str]


class ContractVersion(Tenant, Base):
    __tablename__ = "contract_versions"
    refs = {"contract_id": "contracts"}
    extra = (
        UniqueConstraint("contract_id", "version"),
        one_of("extraction_status", "none", "completed", "failed"),
    )
    contract_id: Mapped[uuid.UUID]
    version: Mapped[int]
    filename: Mapped[str | None]
    media_type: Mapped[str | None]
    content: Mapped[bytes | None] = mapped_column(deferred=True)
    sha256: Mapped[str | None]
    extraction_status: Mapped[str] = mapped_column(default="none")
    extraction: Mapped[dict | None]


class SlaRule(Tenant, Base):
    __tablename__ = "sla_rules"
    refs = {"service_id": "services", "customer_id": "customers"}
    # One rule per scope; changes are new versions.
    extra = (UniqueConstraint("provider_id", "service_id", "customer_id", postgresql_nulls_not_distinct=True),)
    service_id: Mapped[uuid.UUID]
    customer_id: Mapped[uuid.UUID | None]
    name: Mapped[str]


class SlaRuleVersion(Tenant, Base):
    __tablename__ = "sla_rule_versions"
    refs = {"rule_id": "sla_rules", "contract_version_id": "contract_versions"}
    extra = (UniqueConstraint("rule_id", "version"), one_of("status", "draft", "approved", "rejected"))
    rule_id: Mapped[uuid.UUID]
    version: Mapped[int]
    contract_version_id: Mapped[uuid.UUID | None]
    terms: Mapped[dict]
    status: Mapped[str] = mapped_column(default="draft")
    effective_from: Mapped[date]
    approved_by: Mapped[uuid.UUID | None]
    approved_at: Mapped[datetime | None]


class Approval(Tenant, Base):
    __tablename__ = "approvals"
    refs = {"actor_user_id": "users"}
    subject_type: Mapped[str]
    subject_id: Mapped[uuid.UUID]
    decision: Mapped[str]
    actor_user_id: Mapped[uuid.UUID]
    note: Mapped[str] = mapped_column(default="")


class SettlementBatch(Tenant, Base):
    __tablename__ = "settlement_batches"
    refs = {"customer_id": "customers"}
    extra = (
        one_of("status", "processing", "applied", "failed", "voided"),
        one_of("mechanism", "invoice_item", "credit_note"),
        CheckConstraint("amount_minor > 0", name="positive"),
    )
    customer_id: Mapped[uuid.UUID]
    currency: Mapped[str] = mapped_column(String(3))
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    mechanism: Mapped[str]
    status: Mapped[str] = mapped_column(default="processing")
    stripe_invoice_id: Mapped[str | None]
    stripe_subscription_id: Mapped[str | None]
    stripe_object_id: Mapped[str | None]
    attempts: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None]
    applied_at: Mapped[datetime | None]


class CreditEntry(Tenant, Base):
    __tablename__ = "credit_entries"
    refs = {
        "customer_id": "customers",
        "subscription_id": "subscriptions",
        "service_id": "services",
        "incident_id": "incidents",
        "rule_version_id": "sla_rule_versions",
        "reverses_id": "credit_entries",
        "batch_id": "settlement_batches",
    }
    extra = (
        one_of("entry_type", "credit", "adjustment", "reversal"),
        one_of("kind", "sla", "goodwill"),
        CheckConstraint("kind = 'goodwill' or rule_version_id is not null", name="rule_required"),
        UniqueConstraint("reverses_id"),
        one_of("status", "pending_approval", "approved", "applied", "rejected", "superseded", "settlement_failed", "expired"),
        CheckConstraint("amount_minor <> 0", name="nonzero"),
        UniqueConstraint("provider_id", "idempotency_key"),
        Index("ix_credit_entries_period", "subscription_id", "period_start"),
    )
    customer_id: Mapped[uuid.UUID]
    subscription_id: Mapped[uuid.UUID]
    service_id: Mapped[uuid.UUID]
    incident_id: Mapped[uuid.UUID | None]
    rule_version_id: Mapped[uuid.UUID | None]
    kind: Mapped[str] = mapped_column(default="sla", server_default="sla")
    entry_type: Mapped[str] = mapped_column(default="credit")
    reverses_id: Mapped[uuid.UUID | None]
    currency: Mapped[str] = mapped_column(String(3))
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    status: Mapped[str] = mapped_column(default="pending_approval")
    period_start: Mapped[date]
    snapshot: Mapped[dict]
    idempotency_key: Mapped[str]
    claim_required: Mapped[bool] = mapped_column(default=False)
    claim_deadline: Mapped[datetime | None]
    claimed_at: Mapped[datetime | None]
    expires_at: Mapped[datetime | None]
    approved_at: Mapped[datetime | None]
    applied_at: Mapped[datetime | None]
    batch_id: Mapped[uuid.UUID | None]


class CreditIncident(Base):
    __tablename__ = "credit_incidents"
    __table_args__ = (
        ForeignKeyConstraint(["provider_id", "credit_id"], [f"{SCHEMA}.credit_entries.provider_id", f"{SCHEMA}.credit_entries.id"]),
        ForeignKeyConstraint(["provider_id", "incident_id"], [f"{SCHEMA}.incidents.provider_id", f"{SCHEMA}.incidents.id"]),
    )
    provider_id: Mapped[uuid.UUID]
    credit_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    incident_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)


class ClientAlert(Tenant, Base):
    __tablename__ = "client_alerts"
    refs = {"customer_id": "customers", "incident_id": "incidents"}
    extra = (
        UniqueConstraint("customer_id", "incident_id", "kind"),
        one_of("kind", "incident_confirmed", "incident_resolved"),
        one_of("status", "pending", "sent", "failed", "not_configured", "suppressed"),
        Index("ix_client_alerts_due", "status", "next_attempt_at"),
    )
    customer_id: Mapped[uuid.UUID]
    incident_id: Mapped[uuid.UUID]
    kind: Mapped[str]
    payload: Mapped[dict]
    status: Mapped[str]
    attempts: Mapped[int] = mapped_column(default=0)
    next_attempt_at: Mapped[datetime | None]
    sent_at: Mapped[datetime | None]
    last_error: Mapped[str | None]


class Integration(Tenant, Base):
    __tablename__ = "integrations"
    extra = (UniqueConstraint("provider_id", "kind"), one_of("kind", "stripe"))
    kind: Mapped[str]
    account_id: Mapped[str | None]
    secret_encrypted: Mapped[str] = mapped_column(Text)
    webhook_secret_encrypted: Mapped[str | None] = mapped_column(Text)


class WebhookEvent(Tenant, Base):
    __tablename__ = "webhook_events"
    extra = (
        UniqueConstraint("provider_id", "source", "external_id"),
        one_of("status", "received", "processed", "failed", "ignored"),
    )
    source: Mapped[str]
    external_id: Mapped[str]
    type: Mapped[str]
    payload: Mapped[dict]
    status: Mapped[str] = mapped_column(default="received")
    attempts: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None]


class AuditLog(Tenant, Base):
    __tablename__ = "audit_logs"
    actor_user_id: Mapped[uuid.UUID | None]
    action: Mapped[str]
    entity_type: Mapped[str]
    entity_id: Mapped[uuid.UUID]
    detail: Mapped[dict] = mapped_column(default=dict)


class Notification(Tenant, Base):
    __tablename__ = "notifications"
    refs = {"customer_id": "customers"}
    customer_id: Mapped[uuid.UUID | None]
    kind: Mapped[str]
    message: Mapped[str]
    read_at: Mapped[datetime | None]


class Policy(Tenant, Base):
    """A marketplace's cost-allocation policy. Changes are new versions."""
    __tablename__ = "policies"
    extra = (UniqueConstraint("provider_id", "name"),)
    name: Mapped[str]


class PolicyVersion(Tenant, Base):
    __tablename__ = "policy_versions"
    refs = {"policy_id": "policies"}
    extra = (UniqueConstraint("policy_id", "version"), one_of("status", "draft", "approved", "rejected"))
    policy_id: Mapped[uuid.UUID]
    version: Mapped[int]
    terms: Mapped[dict]
    status: Mapped[str] = mapped_column(default="draft")
    effective_from: Mapped[datetime]
    approved_by: Mapped[uuid.UUID | None]
    approved_at: Mapped[datetime | None]


class MarketplaceEvent(Tenant, Base):
    __tablename__ = "marketplace_events"
    refs = {"policy_id": "policies"}
    extra = (UniqueConstraint("provider_id", "external_id"),)
    policy_id: Mapped[uuid.UUID]
    external_id: Mapped[str]
    event_type: Mapped[str]
    occurred_at: Mapped[datetime]
    facts: Mapped[dict]
    parties: Mapped[dict]  # role: the platform's id for that party
    evidence: Mapped[list] = mapped_column(default=list)


class Adjustment(Tenant, Base):
    __tablename__ = "adjustments"
    refs = {"event_id": "marketplace_events", "policy_version_id": "policy_versions"}
    extra = (
        UniqueConstraint("event_id"),
        one_of("decision", "adjust", "no_charge", "no_rule", "needs_review"),
        one_of("status", "needs_review", "pending_approval", "approved", "rejected", "not_required"),
        CheckConstraint("total_minor >= 0", name="total"),
    )
    event_id: Mapped[uuid.UUID]
    policy_version_id: Mapped[uuid.UUID | None]
    decision: Mapped[str]
    rule_id: Mapped[str | None]
    currency: Mapped[str] = mapped_column(String(3))
    total_minor: Mapped[int] = mapped_column(BigInteger)
    status: Mapped[str]
    snapshot: Mapped[dict]
    decided_by: Mapped[uuid.UUID | None]
    decided_at: Mapped[datetime | None]


class AdjustmentLeg(Tenant, Base):
    __tablename__ = "adjustment_legs"
    refs = {"adjustment_id": "adjustments"}
    extra = (CheckConstraint("amount_minor > 0", name="positive"), CheckConstraint("payer_role <> payee_role", name="distinct"))
    adjustment_id: Mapped[uuid.UUID]
    payer_role: Mapped[str]
    payer_ref: Mapped[str | None]  # null for the platform
    payee_role: Mapped[str]
    payee_ref: Mapped[str | None]
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    label: Mapped[str]


class Payment(Tenant, Base):
    """A customer's paid Stripe invoice, read back from Stripe."""
    __tablename__ = "payments"
    refs = {"customer_id": "customers"}
    extra = (UniqueConstraint("provider_id", "stripe_invoice_id"),)
    customer_id: Mapped[uuid.UUID]
    stripe_invoice_id: Mapped[str]
    stripe_subscription_id: Mapped[str | None]
    currency: Mapped[str] = mapped_column(String(3))
    amount_paid_minor: Mapped[int] = mapped_column(BigInteger)
    paid_at: Mapped[datetime]
