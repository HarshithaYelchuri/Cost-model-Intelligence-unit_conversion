"""add line_category to contract_extracted_ingredients

Revision ID: 20260326_lc
Revises: 20260325_arc
Create Date: 2026-03-26
"""

from alembic import op
import sqlalchemy as sa

revision = "20260326_lc"
down_revision = "20260325_arc"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE contract_extracted_ingredients
        ADD COLUMN IF NOT EXISTS line_category VARCHAR(100)
        """
    )


def downgrade() -> None:
    op.drop_column("contract_extracted_ingredients", "line_category")
