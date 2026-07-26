"""bom_items.cost: Numeric -> JSONB month-year mapping (e.g. {"Apr-2026": 12.34})."""

from alembic import op

revision = "20260406_bom_cost_jsonb"
down_revision = "20260406_vp_cost_jsonb"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE bom_items
        ALTER COLUMN cost TYPE JSONB
        USING CASE
            WHEN cost IS NULL THEN NULL
            ELSE jsonb_build_object(
                to_char(CURRENT_DATE, 'Mon-YYYY'),
                cost
            )
        END;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE bom_items
        ALTER COLUMN cost TYPE NUMERIC(10, 2)
        USING (
            CASE
                WHEN cost IS NULL THEN NULL
                ELSE (
                    SELECT MAX((value_txt)::numeric)
                    FROM jsonb_each_text(cost) AS e(key, value_txt)
                )
            END
        );
        """
    )
