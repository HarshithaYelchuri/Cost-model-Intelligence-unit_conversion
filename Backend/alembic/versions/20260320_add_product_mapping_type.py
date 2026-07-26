"""add product.mapping_type

Revision ID: 20260320_map
Revises:
Create Date: 2026-03-20
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "20260320_map"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    insp = inspect(conn)
    if not insp.has_table("products"):
        # Schema may be created later via app startup (create_all); skip additive DDL.
        return
    col_names = {c["name"] for c in insp.get_columns("products")}
    if "mapping_type" not in col_names:
        op.add_column(
            "products",
            sa.Column("mapping_type", sa.String(length=30), nullable=False, server_default="INDEPENDENT"),
        )

    insp = inspect(conn)
    idx_names = {ix["name"] for ix in insp.get_indexes("products")}
    if "ix_products_mapping_type" not in idx_names:
        op.create_index("ix_products_mapping_type", "products", ["mapping_type"], unique=False)

    insp = inspect(conn)
    ck_names = {c["name"] for c in insp.get_check_constraints("products")}
    if "ck_products_mapping_type" not in ck_names:
        op.create_check_constraint(
            "ck_products_mapping_type",
            "products",
            "mapping_type IN ('INDEPENDENT', 'VENDOR_MAPPED')",
        )


def downgrade() -> None:
    conn = op.get_bind()
    insp = inspect(conn)
    if not insp.has_table("products"):
        return
    ck_names = {c["name"] for c in insp.get_check_constraints("products")}
    if "ck_products_mapping_type" in ck_names:
        op.drop_constraint("ck_products_mapping_type", "products", type_="check")

    insp = inspect(conn)
    idx_names = {ix["name"] for ix in insp.get_indexes("products")}
    if "ix_products_mapping_type" in idx_names:
        op.drop_index("ix_products_mapping_type", table_name="products")

    insp = inspect(conn)
    col_names = {c["name"] for c in insp.get_columns("products")}
    if "mapping_type" in col_names:
        op.drop_column("products", "mapping_type")
