"""Decided policies and adjustments cannot be rewritten; legs are append-only."""
from alembic import op

revision = "0006"
down_revision = "787c096c15ff"
branch_labels = depends_on = None

S = "breachback"


def upgrade():
    op.execute(f"create trigger immutable before update or delete on {S}.adjustment_legs "
               f"for each row execute function {S}.deny_change()")
    op.execute(f"create trigger decided before update or delete on {S}.policy_versions "
               f"for each row when (old.status <> 'draft') execute function {S}.deny_change()")
    op.execute(f"create trigger decided before update or delete on {S}.adjustments "
               f"for each row when (old.status in ('approved', 'rejected', 'not_required')) execute function {S}.deny_change()")
    op.execute(f"create trigger no_delete before delete on {S}.marketplace_events "
               f"for each row execute function {S}.deny_change()")


def downgrade():
    op.execute(f"drop trigger no_delete on {S}.marketplace_events")
    op.execute(f"drop trigger decided on {S}.adjustments")
    op.execute(f"drop trigger decided on {S}.policy_versions")
    op.execute(f"drop trigger immutable on {S}.adjustment_legs")
