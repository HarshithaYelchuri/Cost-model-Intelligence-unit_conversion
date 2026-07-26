"""contract_extracted_ingredients minimum order per line

Revision ID: 20260328_moq
Revises: 20260327_cmd
Create Date: 2026-03-28
"""

from alembic import op

revision = "20260328_moq"
down_revision = "20260327_cmd"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE contract_extracted_ingredients
        ADD COLUMN IF NOT EXISTS minimum_order_quantity NUMERIC(15, 4) NOT NULL DEFAULT 0
        """
    )
    op.execute(
        """
        ALTER TABLE contract_extracted_ingredients
        ADD COLUMN IF NOT EXISTS minimum_order_quantity_unit VARCHAR(100) NOT NULL DEFAULT '0'
        """
    )


def downgrade() -> None:
    op.execute(
        "ALTER TABLE contract_extracted_ingredients DROP COLUMN IF EXISTS minimum_order_quantity_unit"
    )
    op.execute(
        "ALTER TABLE contract_extracted_ingredients DROP COLUMN IF EXISTS minimum_order_quantity"
    )
