"""Ledger kind checks; kind is fixed once written."""
from alembic import op

revision = "0004"
down_revision = "45a7d5e22a8f"
branch_labels = depends_on = None

S = "breachback"
FIXED = (
    "provider_id", "customer_id", "subscription_id", "service_id", "incident_id", "rule_version_id",
    "entry_type", "reverses_id", "currency", "amount_minor", "period_start", "snapshot", "idempotency_key", "created_at",
)


def _fixed_trigger(columns):
    changed = " or ".join(f"new.{c} is distinct from old.{c}" for c in columns)
    op.execute(f"drop trigger fixed on {S}.credit_entries")
    op.execute(f"create trigger fixed before update on {S}.credit_entries for each row when ({changed}) "
               f"execute function {S}.deny_change()")


def upgrade():
    op.execute(f"alter table {S}.credit_entries add constraint ck_credit_entries_kind check (kind in ('sla', 'goodwill'))")
    op.execute(f"alter table {S}.credit_entries add constraint ck_credit_entries_rule_required "
               "check (kind = 'goodwill' or rule_version_id is not null)")
    _fixed_trigger((*FIXED, "kind"))


def downgrade():
    _fixed_trigger(FIXED)
    op.execute(f"alter table {S}.credit_entries drop constraint ck_credit_entries_rule_required")
    op.execute(f"alter table {S}.credit_entries drop constraint ck_credit_entries_kind")
