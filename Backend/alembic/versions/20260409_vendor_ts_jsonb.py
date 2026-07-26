"""vendors.total_spend: Numeric -> JSONB (period -> BOM-aggregated spend).

Existing numeric values are dropped; recompute via vendor_bom_spend.refresh_vendor_bom_spend.

Revision id must be <= 32 chars (alembic_version.version_num).
"""

from typing import Sequence, Union

from alembic import op

revision: str = "20260409_vendor_ts_jsonb"
down_revision: Union[str, None] = "20260408_merge_on_hold_heads"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE vendors
        ALTER COLUMN total_spend DROP DEFAULT;
        """
    )
    op.execute(
        """
        ALTER TABLE vendors
        ALTER COLUMN total_spend TYPE JSONB
        USING '{}'::jsonb;
        """
    )
    op.execute(
        """
        ALTER TABLE vendors
        ALTER COLUMN total_spend SET DEFAULT '{}'::jsonb;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE vendors
        ALTER COLUMN total_spend DROP DEFAULT;
        """
    )
    op.execute(
        """
        ALTER TABLE vendors
        ALTER COLUMN total_spend TYPE NUMERIC(15, 2)
        USING 0::numeric;
        """
    )
    op.execute(
        """
        ALTER TABLE vendors
        ALTER COLUMN total_spend SET DEFAULT 0;
        """
    )
