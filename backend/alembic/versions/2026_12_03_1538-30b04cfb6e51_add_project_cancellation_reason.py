"""add project cancellation reason

Revision ID: 30b04cfb6e51
Revises: 33e80de69611
Create Date: 2026-12-03 15:38:08.163254

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "30b04cfb6e51"
down_revision: str | Sequence[str] | None = "33e80de69611"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("projects", sa.Column("cancel_reason", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("projects", "cancelled_at")
    op.drop_column("projects", "cancel_reason")
