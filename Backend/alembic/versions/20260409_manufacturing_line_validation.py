"""Manufacturing line items: contract CEI link + validation fields (parity with raw materials).

Revision ID: 20260409_mfg_validation
Revises: 20260408_merge_on_hold_heads

Idempotent: skips objects that already exist (e.g. column added manually or partial upgrade).
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect
from sqlalchemy.dialects import postgresql

revision: str = "20260409_mfg_validation"
down_revision: Union[str, None] = "20260408_merge_on_hold_heads"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABLE = "manufacturing_line_items"


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    cols = {c["name"] for c in insp.get_columns(_TABLE)}

    if "contract_extracted_ingredient_id" not in cols:
        op.add_column(
            _TABLE,
            sa.Column(
                "contract_extracted_ingredient_id",
                sa.UUID(),
                nullable=True,
            ),
        )

    fk_names = {fk["name"] for fk in insp.get_foreign_keys(_TABLE)}
    if "fk_mli_contract_extracted_ingredient_id" not in fk_names:
        op.create_foreign_key(
            "fk_mli_contract_extracted_ingredient_id",
            _TABLE,
            "contract_extracted_ingredients",
            ["contract_extracted_ingredient_id"],
            ["id"],
            ondelete="SET NULL",
        )

    idx_names = {ix["name"] for ix in insp.get_indexes(_TABLE)}
    if "ix_manufacturing_line_items_contract_extracted_ingredient_id" not in idx_names:
        op.create_index(
            "ix_manufacturing_line_items_contract_extracted_ingredient_id",
            _TABLE,
            ["contract_extracted_ingredient_id"],
            unique=False,
        )

    # Re-fetch columns after possible adds
    cols = {c["name"] for c in inspect(bind).get_columns(_TABLE)}
    if "validation_status" not in cols:
        op.add_column(
            _TABLE,
            sa.Column("validation_status", sa.String(length=32), nullable=True),
        )
    if "review_status" not in cols:
        op.add_column(
            _TABLE,
            sa.Column("review_status", sa.String(length=32), nullable=True),
        )
    if "violations" not in cols:
        op.add_column(
            _TABLE,
            sa.Column(
                "violations",
                postgresql.JSONB(astext_type=sa.Text()),
                nullable=False,
                server_default=sa.text("'[]'::jsonb"),
            ),
        )

    chk_names = {c["name"] for c in inspect(bind).get_check_constraints(_TABLE)}
    if "ck_mli_validation_status" not in chk_names:
        op.create_check_constraint(
            "ck_mli_validation_status",
            _TABLE,
            "validation_status IS NULL OR validation_status IN ("
            "'PENDING', 'PASSED', 'FLAGGED', 'UNMATCHED'"
            ")",
        )
    if "ck_mli_review_status" not in chk_names:
        op.create_check_constraint(
            "ck_mli_review_status",
            _TABLE,
            "review_status IS NULL OR review_status IN ('PENDING', 'APPROVED')",
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    chk_names = {c["name"] for c in insp.get_check_constraints(_TABLE)}
    if "ck_mli_review_status" in chk_names:
        op.drop_constraint("ck_mli_review_status", _TABLE, type_="check")
    if "ck_mli_validation_status" in chk_names:
        op.drop_constraint("ck_mli_validation_status", _TABLE, type_="check")

    cols = {c["name"] for c in insp.get_columns(_TABLE)}
    if "violations" in cols:
        op.drop_column(_TABLE, "violations")
    if "review_status" in cols:
        op.drop_column(_TABLE, "review_status")
    if "validation_status" in cols:
        op.drop_column(_TABLE, "validation_status")

    idx_names = {ix["name"] for ix in insp.get_indexes(_TABLE)}
    if "ix_manufacturing_line_items_contract_extracted_ingredient_id" in idx_names:
        op.drop_index(
            "ix_manufacturing_line_items_contract_extracted_ingredient_id",
            table_name=_TABLE,
        )

    fk_names = {fk["name"] for fk in insp.get_foreign_keys(_TABLE)}
    if "fk_mli_contract_extracted_ingredient_id" in fk_names:
        op.drop_constraint("fk_mli_contract_extracted_ingredient_id", _TABLE, type_="foreignkey")

    cols = {c["name"] for c in inspect(bind).get_columns(_TABLE)}
    if "contract_extracted_ingredient_id" in cols:
        op.drop_column(_TABLE, "contract_extracted_ingredient_id")
