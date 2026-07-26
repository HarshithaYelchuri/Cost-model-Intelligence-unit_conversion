"""Store month-year price/cost mappings as JSONB.

Changes:
- `ingredient_vendor_sources.price` (Numeric) → JSONB month-year mapping
  e.g. {"Apr-2026": 12.34}
  - For existing rows with `contract_id`, we use the linked contract's `start_date`.
  - Otherwise we fall back to `CURRENT_DATE`.

- `products.unit_cost` (Numeric) → JSONB month-year mapping
  e.g. {"Apr-2026": 10.25}
  - For existing rows, we use `CURRENT_DATE`.
"""

from alembic import op

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "20260406_vp_cost_jsonb"
down_revision = "a2d8c2a0d6c1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ingredient_vendor_sources.price: Numeric -> JSONB {month-year: price}
    #
    # We do this in two phases because Postgres doesn't allow correlated subqueries
    # inside an ALTER ... USING transform expression.
    #
    # Phase 1: convert all rows using CURRENT_DATE as a temporary month-year key.
    op.execute(
        """
        ALTER TABLE ingredient_vendor_sources
        ALTER COLUMN price TYPE JSONB
        USING jsonb_build_object(to_char(CURRENT_DATE, 'Mon-YYYY'), price);
        """
    )

    # Phase 2: for rows with contract_id, update the JSON key to contract.start_date.
    # COALESCE handles nested JSON (e.g. double-wrapped objects) where ->> would not cast to numeric.
    op.execute(
        """
        UPDATE ingredient_vendor_sources ivs
        SET price = jsonb_build_object(
            to_char(c.start_date, 'Mon-YYYY'),
            COALESCE(
                CASE
                    WHEN jsonb_typeof(ivs.price -> to_char(CURRENT_DATE, 'Mon-YYYY')) = 'number'
                        THEN (ivs.price ->> to_char(CURRENT_DATE, 'Mon-YYYY'))::numeric
                    ELSE NULL
                END,
                (
                    SELECT MAX((value)::numeric)
                    FROM jsonb_each(ivs.price)
                    WHERE jsonb_typeof(value) = 'number'
                )
            )
        )
        FROM contracts c
        WHERE ivs.contract_id = c.id
          AND COALESCE(
                CASE
                    WHEN jsonb_typeof(ivs.price -> to_char(CURRENT_DATE, 'Mon-YYYY')) = 'number'
                        THEN (ivs.price ->> to_char(CURRENT_DATE, 'Mon-YYYY'))::numeric
                    ELSE NULL
                END,
                (
                    SELECT MAX((value)::numeric)
                    FROM jsonb_each(ivs.price)
                    WHERE jsonb_typeof(value) = 'number'
                )
            ) IS NOT NULL;
        """
    )

    # products.unit_cost: Numeric -> JSONB {month-year: unit_cost}
    op.execute(
        """
        ALTER TABLE products
        ALTER COLUMN unit_cost TYPE JSONB
        USING CASE
            WHEN unit_cost IS NULL THEN NULL
            ELSE jsonb_build_object(
                to_char(CURRENT_DATE, 'Mon-YYYY'),
                unit_cost
            )
        END;
        """
    )


def downgrade() -> None:
    # Best-effort downgrade: convert JSONB mapping back into a single numeric by taking
    # the maximum JSONB value.
    op.execute(
        """
        ALTER TABLE ingredient_vendor_sources
        ALTER COLUMN price TYPE NUMERIC(10, 2)
        USING (
            SELECT MAX((value_txt)::numeric)
            FROM jsonb_each_text(price) AS e(key, value_txt)
        );
        """
    )

    op.execute(
        """
        ALTER TABLE products
        ALTER COLUMN unit_cost TYPE NUMERIC(10, 2)
        USING (
            SELECT MAX((value_txt)::numeric)
            FROM jsonb_each_text(unit_cost) AS e(key, value_txt)
        );
        """
    )

