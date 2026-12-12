"""Ledger, approved rules and history cannot be rewritten."""
from alembic import op

revision = "0002"
down_revision = "7c8b27cf4ecc"
branch_labels = depends_on = None

S = "breachback"
APPEND_ONLY = ("audit_logs", "incident_events", "approvals", "credit_incidents")
LEDGER_FIXED = (
    "provider_id", "customer_id", "subscription_id", "service_id", "incident_id", "rule_version_id",
    "entry_type", "reverses_id", "currency", "amount_minor", "period_start", "snapshot", "idempotency_key", "created_at",
)


def upgrade():
    op.execute(f"""
    create function {S}.deny_change() returns trigger language plpgsql as $$
    begin raise exception '% rows are immutable', tg_table_name; end $$
    """)
    for table in APPEND_ONLY:
        op.execute(f"create trigger immutable before update or delete on {S}.{table} for each row execute function {S}.deny_change()")
    op.execute(f"create trigger no_delete before delete on {S}.credit_entries for each row execute function {S}.deny_change()")
    changed = " or ".join(f"new.{c} is distinct from old.{c}" for c in LEDGER_FIXED)
    op.execute(f"create trigger fixed before update on {S}.credit_entries for each row when ({changed}) execute function {S}.deny_change()")
    op.execute(f"""
    create trigger decided before update or delete on {S}.sla_rule_versions
    for each row when (old.status <> 'draft') execute function {S}.deny_change()
    """)


def downgrade():
    for table in APPEND_ONLY:
        op.execute(f"drop trigger immutable on {S}.{table}")
    op.execute(f"drop trigger no_delete on {S}.credit_entries")
    op.execute(f"drop trigger fixed on {S}.credit_entries")
    op.execute(f"drop trigger decided on {S}.sla_rule_versions")
    op.execute(f"drop function {S}.deny_change()")
