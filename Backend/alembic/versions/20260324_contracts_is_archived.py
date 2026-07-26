"""contracts: add is_archived + index

Revision ID: 20260324_arch
Revises: 20260320_map
Create Date: 2026-03-24

Keeps ORM and PostgreSQL in sync for production deployments.
If you already added this column manually, run: alembic stamp 20260324_arch
"""

from alembic import op
import sqlalchemy as sa

revision = "20260324_arch"
down_revision = "20260320_map"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c["name"] for c in insp.get_columns("contracts")}
    if "is_archived" not in cols:
        op.add_column(
            "contracts",
            sa.Column(
                "is_archived",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("false"),
            ),
        )
    idx_names = {i["name"] for i in sa.inspect(bind).get_indexes("contracts")}
    if "ix_contracts_is_archived" not in idx_names:
        op.create_index("ix_contracts_is_archived", "contracts", ["is_archived"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_contracts_is_archived", table_name="contracts")
    op.drop_column("contracts", "is_archived")
