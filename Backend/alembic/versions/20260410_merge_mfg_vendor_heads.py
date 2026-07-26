"""Merge parallel 20260409 heads (manufacturing line validation vs vendor total_spend JSONB).

Revision ID: 20260410_merge_mfg_vendor
Revises: 20260409_mfg_validation, 20260409_vendor_ts_jsonb
"""

from typing import Sequence, Union

revision: str = "20260410_merge_mfg_vendor"
down_revision: Union[str, None] = (
    "20260409_mfg_validation",
    "20260409_vendor_ts_jsonb",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
