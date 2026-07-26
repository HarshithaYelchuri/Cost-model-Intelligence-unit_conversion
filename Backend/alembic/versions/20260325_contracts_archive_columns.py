"""contracts soft-archive columns (is_archived, deleted_at, deleted_by)

Revision ID: 20260325_arc
Revises: 20260324_cre
Create Date: 2026-03-25
"""

from alembic import op

revision = "20260325_arc"
down_revision = "20260324_cre"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Idempotent for DBs created before these columns existed on the model
    op.execute(
        """
        ALTER TABLE contracts
        ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false
        """
    )
    op.execute(
        """
        ALTER TABLE contracts
        ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ
        """
    )
    op.execute(
        """
        ALTER TABLE contracts
        ADD COLUMN IF NOT EXISTS deleted_by UUID
        """
    )
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'fk_contracts_deleted_by_users'
            ) THEN
                ALTER TABLE contracts
                ADD CONSTRAINT fk_contracts_deleted_by_users
                FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE SET NULL;
            END IF;
        END $$;
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_contracts_is_archived ON contracts (is_archived)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_contracts_is_archived")
    op.execute(
        "ALTER TABLE contracts DROP CONSTRAINT IF EXISTS fk_contracts_deleted_by_users"
    )
    op.execute("ALTER TABLE contracts DROP COLUMN IF EXISTS deleted_by")
    op.execute("ALTER TABLE contracts DROP COLUMN IF EXISTS deleted_at")
    op.execute("ALTER TABLE contracts DROP COLUMN IF EXISTS is_archived")
