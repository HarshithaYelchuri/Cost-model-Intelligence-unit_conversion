"""merge contract branches

Revision ID: 716f8e50307b
Revises: 20260324_arch, 20260328_moq
Create Date: 2026-03-25 22:05:12.292089

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '716f8e50307b'
down_revision: Union[str, None] = ('20260324_arch', '20260328_moq')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
