"""cost_models.previous_cost_model_id self-FK for version chain

Revision ID: 20260330_prev_cm
Revises: 20260330_roc
Create Date: 2026-03-30
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect
from sqlalchemy.dialects.postgresql import UUID

revision = "20260330_prev_cm"
down_revision = "20260330_roc"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    cols = {c["name"] for c in insp.get_columns("cost_models")}
    if "previous_cost_model_id" not in cols:
        op.add_column(
            "cost_models",
            sa.Column("previous_cost_model_id", UUID(as_uuid=True), nullable=True),
        )
    idxs = {ix["name"] for ix in insp.get_indexes("cost_models")}
    if "ix_cost_models_previous_cost_model_id" not in idxs:
        op.create_index(
            "ix_cost_models_previous_cost_model_id",
            "cost_models",
            ["previous_cost_model_id"],
            unique=False,
        )
    fks = {fk["name"] for fk in insp.get_foreign_keys("cost_models")}
    if "fk_cost_models_previous_cost_model_id_cost_models" not in fks:
        op.create_foreign_key(
            "fk_cost_models_previous_cost_model_id_cost_models",
            "cost_models",
            "cost_models",
            ["previous_cost_model_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    op.drop_constraint(
        "fk_cost_models_previous_cost_model_id_cost_models",
        "cost_models",
        type_="foreignkey",
    )
    op.drop_index("ix_cost_models_previous_cost_model_id", table_name="cost_models")
    op.drop_column("cost_models", "previous_cost_model_id")
