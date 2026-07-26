"""contract_raw_extraction and contract_upload_idempotency

Revision ID: 20260324_cre
Revises: 20260320_map
Create Date: 2026-03-24
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect
from sqlalchemy.dialects import postgresql

revision = "20260324_cre"
down_revision = "20260320_map"
branch_labels = None
depends_on = None


def _index_names(table: str) -> set[str]:
    bind = op.get_bind()
    if not inspect(bind).has_table(table):
        return set()
    return {ix["name"] for ix in inspect(bind).get_indexes(table)}


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)

    if not insp.has_table("contract_raw_extraction"):
        op.create_table(
            "contract_raw_extraction",
            sa.Column("id", sa.Uuid(), nullable=False),
            sa.Column("contract_id", sa.Uuid(), nullable=False),
            sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["contract_id"], ["contracts.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
    if "ix_contract_raw_extraction_contract_id" not in _index_names("contract_raw_extraction"):
        op.create_index(
            "ix_contract_raw_extraction_contract_id",
            "contract_raw_extraction",
            ["contract_id"],
            unique=False,
        )

    insp = inspect(bind)
    if not insp.has_table("contract_upload_idempotency"):
        op.create_table(
            "contract_upload_idempotency",
            sa.Column("id", sa.Uuid(), nullable=False),
            sa.Column("idempotency_key", sa.String(length=128), nullable=False),
            sa.Column("contract_id", sa.Uuid(), nullable=False),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["contract_id"], ["contracts.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
    cid_idx = op.f("ix_contract_upload_idempotency_contract_id")
    key_idx = op.f("ix_contract_upload_idempotency_idempotency_key")
    idx = _index_names("contract_upload_idempotency")
    if cid_idx not in idx:
        op.create_index(
            cid_idx,
            "contract_upload_idempotency",
            ["contract_id"],
            unique=False,
        )
    if key_idx not in idx:
        op.create_index(
            key_idx,
            "contract_upload_idempotency",
            ["idempotency_key"],
            unique=True,
        )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_contract_upload_idempotency_idempotency_key"),
        table_name="contract_upload_idempotency",
    )
    op.drop_index(
        op.f("ix_contract_upload_idempotency_contract_id"),
        table_name="contract_upload_idempotency",
    )
    op.drop_table("contract_upload_idempotency")
    op.drop_index("ix_contract_raw_extraction_contract_id", table_name="contract_raw_extraction")
    op.drop_table("contract_raw_extraction")
