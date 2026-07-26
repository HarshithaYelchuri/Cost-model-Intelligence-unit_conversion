"""Merge parallel heads from 20260406_bom_cost_jsonb (cm_pending chain vs contract on_hold).

Revision ID: 20260408_merge_on_hold_heads
Revises: 20260408_contracts_on_hold, 20260407_on_hold
"""

from typing import Sequence, Union

revision: str = "20260408_merge_on_hold_heads"
down_revision: Union[str, None] = ("20260408_contracts_on_hold", "20260407_on_hold")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
