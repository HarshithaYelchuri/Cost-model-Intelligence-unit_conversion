"""Allow ContractRawExtraction.contract_id to be nullable for file-hash caching.

We create preview raw-extraction rows from `POST /contracts/raw-extract` before a real
`contracts.id` exists. The model/code relies on `contract_id IS NULL` being valid.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "a2d8c2a0d6c1"
down_revision: Union[str, None] = "3075afb421dc"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Make contract_id nullable so preview caching can insert rows without a contract.
    op.alter_column(
        "contract_raw_extraction",
        "contract_id",
        existing_type=sa.UUID(),
        nullable=True,
    )

    # Ensure `file_hash` lookup index exists for fast cache hits.
    # We use `to_regclass` to avoid failing if the index is already present.
    bind = op.get_bind()
    idx_exists = bind.execute(
        sa.text("SELECT to_regclass('public.ix_contract_raw_extraction_file_hash')")
    ).scalar()
    if idx_exists is None:
        op.create_index(
            "ix_contract_raw_extraction_file_hash",
            "contract_raw_extraction",
            ["file_hash"],
            unique=False,
        )


def downgrade() -> None:
    # Best-effort downgrade: set non-nullable back.
    op.alter_column(
        "contract_raw_extraction",
        "contract_id",
        existing_type=sa.UUID(),
        nullable=False,
    )
    bind = op.get_bind()
    idx_exists = bind.execute(
        sa.text("SELECT to_regclass('public.ix_contract_raw_extraction_file_hash')")
    ).scalar()
    if idx_exists is not None:
        op.drop_index("ix_contract_raw_extraction_file_hash", table_name="contract_raw_extraction")

