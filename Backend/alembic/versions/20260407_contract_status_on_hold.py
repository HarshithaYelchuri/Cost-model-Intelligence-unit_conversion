"""Allow contract status On Hold (materials extraction gate).

Revision ID: 20260407_on_hold
Revises: 20260406_bom_cost_jsonb
"""

from alembic import op

revision = "20260407_on_hold"
down_revision = "20260406_bom_cost_jsonb"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_contracts_status", "contracts", type_="check")
    op.create_check_constraint(
        "ck_contracts_status",
        "contracts",
        "status IN ("
        "'Active', 'Pending Review', 'Expired', 'Under Negotiation', "
        "'AI Processing', 'Superseded', 'On Hold'"
        ")",
    )


def downgrade() -> None:
    op.execute(
        "UPDATE contracts SET status = 'Pending Review' WHERE status = 'On Hold'"
    )
    op.drop_constraint("ck_contracts_status", "contracts", type_="check")
    op.create_check_constraint(
        "ck_contracts_status",
        "contracts",
        "status IN ("
        "'Active', 'Pending Review', 'Expired', 'Under Negotiation', "
        "'AI Processing', 'Superseded'"
        ")",
    )
