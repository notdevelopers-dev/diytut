"""Add organization avatar

Revision ID: e791732dea85
Revises: 31089e7c4358
Create Date: 2026-12-10 10:43:54.060378

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e791732dea85"
down_revision: str | Sequence[str] | None = "31089e7c4358"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Значення в порядку моделі (OrgAvatarEnum); їх порядок звіряє test_db_enum_matches_model
AVATARS = (
    "truck",
    "heart",
    "home",
    "paw",
    "leaf",
    "book",
    "medical",
    "people",
    "shield",
    "box",
)
avatar_enum = postgresql.ENUM(*AVATARS, name="orgavatarenum", create_type=False)


def upgrade() -> None:
    """Upgrade schema."""
    # add_column сам тип не створює
    avatar_enum.create(op.get_bind())
    # Наявні організації отримують іконку з макета, як і нові, що не обрали іншої
    op.add_column(
        "organizations",
        sa.Column("avatar", avatar_enum, server_default="truck", nullable=False),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("organizations", "avatar")
    avatar_enum.drop(op.get_bind())
