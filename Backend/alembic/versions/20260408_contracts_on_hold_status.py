"""contracts: allow On Hold status for pending-actions workflow."""

from alembic import op

revision = "20260408_contracts_on_hold"
down_revision = "20260407_cm_pending"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE contracts DROP CONSTRAINT IF EXISTS ck_contracts_status")
    op.create_check_constraint(
        "ck_contracts_status",
        "contracts",
        "status IN ("
        "'Active', 'Pending Review', 'On Hold', 'Expired', 'Under Negotiation', 'AI Processing', 'Superseded'"
        ")",
    )


def downgrade() -> None:
    op.execute("ALTER TABLE contracts DROP CONSTRAINT IF EXISTS ck_contracts_status")
    op.create_check_constraint(
        "ck_contracts_status",
        "contracts",
        "status IN ('Active', 'Pending Review', 'Expired', 'Under Negotiation', 'AI Processing', 'Superseded')",
    )
