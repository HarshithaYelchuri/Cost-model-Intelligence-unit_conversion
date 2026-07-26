"""contracts contract_metadata JSONB

Revision ID: 20260327_cmd
Revises: 20260326_lc
Create Date: 2026-03-27
"""

from alembic import op

revision = "20260327_cmd"
down_revision = "20260326_lc"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE contracts
        ADD COLUMN IF NOT EXISTS contract_metadata JSONB NOT NULL DEFAULT '{}'::jsonb
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE contracts DROP COLUMN IF EXISTS contract_metadata")
