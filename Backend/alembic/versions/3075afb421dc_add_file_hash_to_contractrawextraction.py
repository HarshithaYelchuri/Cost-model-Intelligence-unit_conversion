"""Add file_hash to ContractRawExtraction

Revision ID: 3075afb421dc
Revises: 20260326_vc_text
Create Date: 2026-03-31 10:18:04.923041

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '3075afb421dc'
down_revision: Union[str, None] = '20260326_vc_text'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Idempotent: DBs that already applied this DDL outside Alembic (or retried) keep working.
    op.execute(
        sa.text(
            "ALTER TABLE contract_raw_extraction ADD COLUMN IF NOT EXISTS file_hash VARCHAR(255)"
        )
    )
    op.alter_column('contract_raw_extraction', 'contract_id', existing_type=sa.UUID(), nullable=True)
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_contract_raw_extraction_file_hash "
            "ON contract_raw_extraction (file_hash)"
        )
    )
    op.execute(sa.text("DROP INDEX IF EXISTS uq_ili_cost_model_source_row"))


def downgrade() -> None:
    op.create_index(
        'uq_ili_cost_model_source_row',
        'ingredient_line_items',
        ['cost_model_id', 'source_row_key'],
        unique=True,
        postgresql_where=sa.text('(source_row_key IS NOT NULL)'),
    )
    op.execute(sa.text("DROP INDEX IF EXISTS ix_contract_raw_extraction_file_hash"))
    op.execute(
        sa.text("ALTER TABLE contract_raw_extraction DROP COLUMN IF EXISTS file_hash")
    )
