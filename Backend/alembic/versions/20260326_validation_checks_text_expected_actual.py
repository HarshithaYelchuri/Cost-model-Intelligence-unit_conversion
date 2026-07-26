"""validation_checks.expected and .actual: VARCHAR(255) -> TEXT for long structured values.

Revision ID: 20260326_vc_text
Revises: 20260330_prev_cm
Create Date: 2026-03-26
"""

from alembic import op
import sqlalchemy as sa

revision = "20260326_vc_text"
down_revision = "20260330_prev_cm"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "validation_checks",
        "expected",
        existing_type=sa.String(255),
        type_=sa.Text(),
        existing_nullable=True,
    )
    op.alter_column(
        "validation_checks",
        "actual",
        existing_type=sa.String(255),
        type_=sa.Text(),
        existing_nullable=True,
    )


def downgrade() -> None:
    op.alter_column(
        "validation_checks",
        "expected",
        existing_type=sa.Text(),
        type_=sa.String(255),
        existing_nullable=True,
    )
    op.alter_column(
        "validation_checks",
        "actual",
        existing_type=sa.Text(),
        type_=sa.String(255),
        existing_nullable=True,
    )
