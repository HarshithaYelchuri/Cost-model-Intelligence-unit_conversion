"""Widen per-unit price columns to NUMERIC(12,6) so per-gram prices (e.g. $0.0074/g) are not rounded to cents."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "20261029_unit_price_precision"
down_revision: Union[str, None] = "20260505_ing_prev_prices_period"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_COLUMNS = [
    ("ingredient_line_items", "unit_cost"),
    ("ingredient_line_items", "prior_cost"),
    ("contract_extracted_ingredients", "extracted_price"),
    ("ingredients", "current_price"),
    ("ingredients", "previous_price"),
    ("ingredient_price_history", "price"),
]


def upgrade() -> None:
    for table, column in _COLUMNS:
        op.alter_column(table, column, type_=sa.Numeric(12, 6), existing_type=sa.Numeric(10, 2))


def downgrade() -> None:
    for table, column in _COLUMNS:
        op.alter_column(table, column, type_=sa.Numeric(10, 2), existing_type=sa.Numeric(12, 6))
