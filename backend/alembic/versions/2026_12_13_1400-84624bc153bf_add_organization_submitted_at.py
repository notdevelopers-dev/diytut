"""add organization submitted_at

Revision ID: 84624bc153bf
Revises: e791732dea85
Create Date: 2026-12-13 14:00:28.562904

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "84624bc153bf"
down_revision: str | Sequence[str] | None = "e791732dea85"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "organizations",
        sa.Column(
            "submitted_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    # Наявні організації подано тоді ж, коли створено. Час повторної подачі (задача 509) не
    # зберігався: для повторно поданих на перевірці найближчий до нього — updated_at
    op.execute(
        """
        UPDATE organizations
        SET submitted_at = CASE
            WHEN status = 'pending' AND reviewed_at IS NOT NULL THEN updated_at
            ELSE created_at
        END
        """
    )
    op.drop_index(op.f("ix_organizations_created_at_id"), table_name="organizations")
    op.create_index(
        "ix_organizations_status_submitted_at_id",
        "organizations",
        ["status", sa.literal_column("submitted_at DESC"), sa.literal_column("id DESC")],
        unique=False,
    )
    op.create_index(
        "ix_organizations_submitted_at_id", "organizations", ["submitted_at", "id"], unique=False
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_organizations_submitted_at_id", table_name="organizations")
    op.drop_index("ix_organizations_status_submitted_at_id", table_name="organizations")
    op.create_index(
        op.f("ix_organizations_created_at_id"), "organizations", ["created_at", "id"], unique=False
    )
    op.drop_column("organizations", "submitted_at")
