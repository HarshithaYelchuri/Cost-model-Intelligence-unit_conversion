"""cost model contract pipeline: blob fields, statuses, line validation, review history

Revision ID: 20260329_cmp
Revises: 716f8e50307b
Create Date: 2026-03-29
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect
from sqlalchemy.dialects.postgresql import JSONB

revision = "20260329_cmp"
down_revision = "716f8e50307b"
branch_labels = None
depends_on = None


def _cols(table: str) -> set[str]:
    bind = op.get_bind()
    if not inspect(bind).has_table(table):
        return set()
    return {c["name"] for c in inspect(bind).get_columns(table)}


def _indexes(table: str) -> set[str]:
    bind = op.get_bind()
    if not inspect(bind).has_table(table):
        return set()
    return {ix["name"] for ix in inspect(bind).get_indexes(table)}


def _fks(table: str) -> set[str]:
    bind = op.get_bind()
    if not inspect(bind).has_table(table):
        return set()
    return {fk["name"] for fk in inspect(bind).get_foreign_keys(table)}


def _checks(table: str) -> set[str]:
    bind = op.get_bind()
    if not inspect(bind).has_table(table):
        return set()
    return {c["name"] for c in inspect(bind).get_check_constraints(table)}


def upgrade() -> None:
    bind = op.get_bind()

    op.execute("ALTER TABLE cost_models DROP CONSTRAINT IF EXISTS ck_cost_models_status")
    op.create_check_constraint(
        "ck_cost_models_status",
        "cost_models",
        "status IN ("
        "'Draft', 'Pending Validation', 'Validated', 'Rejected', 'Approved', "
        "'UPLOADED', 'EXTRACTED', 'VALIDATED', 'PENDING_REVIEW', 'APPROVED'"
        ")",
    )

    if "blob_name" not in _cols("cost_models"):
        op.add_column("cost_models", sa.Column("blob_name", sa.String(500), nullable=True))
    if "blob_url" not in _cols("cost_models"):
        op.add_column("cost_models", sa.Column("blob_url", sa.String(1024), nullable=True))
    op.alter_column("cost_models", "product_id", existing_type=sa.UUID(), nullable=True)

    op.execute("ALTER TABLE ingredient_line_items DROP CONSTRAINT IF EXISTS ck_ili_status")
    op.create_check_constraint(
        "ck_ili_status",
        "ingredient_line_items",
        "status IN ('Approved', 'Flagged', 'Pending', 'Rejected')",
    )

    if "contract_extracted_ingredient_id" not in _cols("ingredient_line_items"):
        op.add_column(
            "ingredient_line_items",
            sa.Column("contract_extracted_ingredient_id", sa.UUID(), nullable=True),
        )
    if "fk_ili_contract_extracted_ingredient" not in _fks("ingredient_line_items"):
        op.create_foreign_key(
            "fk_ili_contract_extracted_ingredient",
            "ingredient_line_items",
            "contract_extracted_ingredients",
            ["contract_extracted_ingredient_id"],
            ["id"],
            ondelete="SET NULL",
        )
    cei_idx = op.f("ix_ingredient_line_items_contract_extracted_ingredient_id")
    if cei_idx not in _indexes("ingredient_line_items"):
        op.create_index(
            cei_idx,
            "ingredient_line_items",
            ["contract_extracted_ingredient_id"],
            unique=False,
        )

    if "unit" not in _cols("ingredient_line_items"):
        op.add_column("ingredient_line_items", sa.Column("unit", sa.String(50), nullable=True))
    if "validation_status" not in _cols("ingredient_line_items"):
        op.add_column(
            "ingredient_line_items",
            sa.Column("validation_status", sa.String(32), nullable=True),
        )
    if "review_status" not in _cols("ingredient_line_items"):
        op.add_column(
            "ingredient_line_items",
            sa.Column("review_status", sa.String(32), nullable=True),
        )
    if "violations" not in _cols("ingredient_line_items"):
        op.add_column(
            "ingredient_line_items",
            sa.Column("violations", JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        )
    if "source_row_key" not in _cols("ingredient_line_items"):
        op.add_column(
            "ingredient_line_items",
            sa.Column("source_row_key", sa.String(512), nullable=True),
        )

    op.execute("ALTER TABLE ingredient_line_items DROP CONSTRAINT IF EXISTS ck_ili_validation_status")
    op.create_check_constraint(
        "ck_ili_validation_status",
        "ingredient_line_items",
        "validation_status IS NULL OR validation_status IN ("
        "'PENDING', 'PASSED', 'FLAGGED', 'UNMATCHED'"
        ")",
    )
    op.execute("ALTER TABLE ingredient_line_items DROP CONSTRAINT IF EXISTS ck_ili_review_status")
    op.create_check_constraint(
        "ck_ili_review_status",
        "ingredient_line_items",
        "review_status IS NULL OR review_status IN ('PENDING', 'APPROVED')",
    )

    op.execute(
        """
        UPDATE ingredient_line_items SET
          validation_status = CASE
            WHEN status = 'Approved' THEN 'PASSED'
            WHEN status = 'Flagged' THEN 'FLAGGED'
            ELSE 'PENDING'
          END,
          review_status = CASE
            WHEN status = 'Approved' THEN 'APPROVED'
            ELSE 'PENDING'
          END,
          source_row_key = COALESCE(source_row_key, 'migrated-' || id::text)
        """
    )

    if "uq_ili_cost_model_source_row" not in _indexes("ingredient_line_items"):
        op.create_index(
            "uq_ili_cost_model_source_row",
            "ingredient_line_items",
            ["cost_model_id", "source_row_key"],
            unique=True,
            postgresql_where=sa.text("source_row_key IS NOT NULL"),
        )

    if "llm_enrichment" not in _cols("contract_terms"):
        op.add_column(
            "contract_terms",
            sa.Column(
                "llm_enrichment",
                JSONB(),
                nullable=False,
                server_default=sa.text("'{}'::jsonb"),
            ),
        )

    if "rules" not in _cols("contract_extracted_ingredients"):
        op.add_column(
            "contract_extracted_ingredients",
            sa.Column(
                "rules",
                JSONB(),
                nullable=False,
                server_default=sa.text("'{}'::jsonb"),
            ),
        )

    if "summary_json" not in _cols("validation_reports"):
        op.add_column(
            "validation_reports",
            sa.Column("summary_json", JSONB(), nullable=True),
        )

    if not inspect(bind).has_table("ingredient_line_review_history"):
        op.create_table(
            "ingredient_line_review_history",
            sa.Column("id", sa.UUID(), nullable=False),
            sa.Column("ingredient_line_item_id", sa.UUID(), nullable=False),
            sa.Column("previous_review_status", sa.String(32), nullable=True),
            sa.Column("new_review_status", sa.String(32), nullable=False),
            sa.Column("changed_by", sa.UUID(), nullable=True),
            sa.Column(
                "changed_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column("note", sa.Text(), nullable=True),
            sa.ForeignKeyConstraint(
                ["changed_by"],
                ["users.id"],
                ondelete="SET NULL",
            ),
            sa.ForeignKeyConstraint(
                ["ingredient_line_item_id"],
                ["ingredient_line_items.id"],
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint("id"),
        )
    hist_idx = op.f("ix_ingredient_line_review_history_ingredient_line_item_id")
    if hist_idx not in _indexes("ingredient_line_review_history"):
        op.create_index(
            hist_idx,
            "ingredient_line_review_history",
            ["ingredient_line_item_id"],
            unique=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    if inspect(bind).has_table("ingredient_line_review_history"):
        hist_idx = op.f("ix_ingredient_line_review_history_ingredient_line_item_id")
        if hist_idx in _indexes("ingredient_line_review_history"):
            op.drop_index(hist_idx, table_name="ingredient_line_review_history")
        op.drop_table("ingredient_line_review_history")

    if "summary_json" in _cols("validation_reports"):
        op.drop_column("validation_reports", "summary_json")
    if "rules" in _cols("contract_extracted_ingredients"):
        op.drop_column("contract_extracted_ingredients", "rules")
    if "llm_enrichment" in _cols("contract_terms"):
        op.drop_column("contract_terms", "llm_enrichment")

    if "uq_ili_cost_model_source_row" in _indexes("ingredient_line_items"):
        op.drop_index("uq_ili_cost_model_source_row", table_name="ingredient_line_items")

    op.execute("ALTER TABLE ingredient_line_items DROP CONSTRAINT IF EXISTS ck_ili_review_status")
    op.execute("ALTER TABLE ingredient_line_items DROP CONSTRAINT IF EXISTS ck_ili_validation_status")

    cei_idx = op.f("ix_ingredient_line_items_contract_extracted_ingredient_id")
    if cei_idx in _indexes("ingredient_line_items"):
        op.drop_index(cei_idx, table_name="ingredient_line_items")
    if "fk_ili_contract_extracted_ingredient" in _fks("ingredient_line_items"):
        op.drop_constraint("fk_ili_contract_extracted_ingredient", "ingredient_line_items", type_="foreignkey")
    for col in ("source_row_key", "violations", "review_status", "validation_status", "unit", "contract_extracted_ingredient_id"):
        if col in _cols("ingredient_line_items"):
            op.drop_column("ingredient_line_items", col)

    op.execute("ALTER TABLE ingredient_line_items DROP CONSTRAINT IF EXISTS ck_ili_status")
    op.create_check_constraint(
        "ck_ili_status",
        "ingredient_line_items",
        "status IN ('Approved', 'Flagged', 'Pending')",
    )

    op.alter_column("cost_models", "product_id", existing_type=sa.UUID(), nullable=False)
    if "blob_url" in _cols("cost_models"):
        op.drop_column("cost_models", "blob_url")
    if "blob_name" in _cols("cost_models"):
        op.drop_column("cost_models", "blob_name")

    op.execute("ALTER TABLE cost_models DROP CONSTRAINT IF EXISTS ck_cost_models_status")
    op.create_check_constraint(
        "ck_cost_models_status",
        "cost_models",
        "status IN ('Draft', 'Pending Validation', 'Validated', 'Rejected', 'Approved')",
    )
