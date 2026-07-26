"""Add ingredients.previous_prices_by_period JSONB (month-year -> prior master price on publish)."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260505_ing_prev_prices_period"
down_revision: Union[str, None] = "20260410_merge_mfg_vendor"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "ingredients",
        sa.Column(
            "previous_prices_by_period",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )


def downgrade() -> None:
    op.drop_column("ingredients", "previous_prices_by_period")
