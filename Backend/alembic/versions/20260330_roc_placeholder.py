"""Placeholder revision — matches local DB alembic_version when revision existed only on disk.

If your database row was already advanced past this, upgrade() is a no-op.

Revision ID: 20260330_roc
Revises: 20260329_cmp
Create Date: 2026-03-30
"""

revision = "20260330_roc"
down_revision = "20260329_cmp"
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
