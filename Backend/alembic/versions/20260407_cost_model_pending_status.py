"""cost_models: PENDING replaces PENDING_REVIEW for flagged validation."""

from alembic import op

revision = "20260407_cm_pending"
down_revision = "20260406_bom_cost_jsonb"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Drop check first: existing rows cannot become PENDING while old constraint disallows it.
    op.execute("ALTER TABLE cost_models DROP CONSTRAINT IF EXISTS ck_cost_models_status")
    op.execute(
        "UPDATE cost_models SET status = 'PENDING' WHERE status = 'PENDING_REVIEW'"
    )
    op.create_check_constraint(
        "ck_cost_models_status",
        "cost_models",
        "status IN ("
        "'Draft', 'Pending Validation', 'Validated', 'Rejected', 'Approved', "
        "'UPLOADED', 'EXTRACTED', 'VALIDATED', 'PENDING', 'APPROVED'"
        ")",
    )


def downgrade() -> None:
    op.execute("ALTER TABLE cost_models DROP CONSTRAINT IF EXISTS ck_cost_models_status")
    op.execute(
        "UPDATE cost_models SET status = 'PENDING_REVIEW' WHERE status = 'PENDING'"
    )
    op.create_check_constraint(
        "ck_cost_models_status",
        "cost_models",
        "status IN ("
        "'Draft', 'Pending Validation', 'Validated', 'Rejected', 'Approved', "
        "'UPLOADED', 'EXTRACTED', 'VALIDATED', 'PENDING_REVIEW', 'APPROVED'"
        ")",
    )
