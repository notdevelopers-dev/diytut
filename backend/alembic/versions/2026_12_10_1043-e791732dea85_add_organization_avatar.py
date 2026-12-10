"""Add organization avatar

Аватарка організації (одна з базових іконок) і та сама аватарка в чернетці заявки: подача
передає її організації.

Revision ID: e791732dea85
Revises: 6478c3c96f33
Create Date: 2026-12-10 10:43:54.060378

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e791732dea85"
down_revision: str | Sequence[str] | None = "6478c3c96f33"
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
    # Наявні організації й чернетки отримують іконку з макета, як і нові, що не обрали іншої
    for table in ("organizations", "organization_drafts"):
        op.add_column(
            table,
            sa.Column("avatar", avatar_enum, server_default="truck", nullable=False),
        )


def downgrade() -> None:
    """Downgrade schema."""
    for table in ("organization_drafts", "organizations"):
        op.drop_column(table, "avatar")
    avatar_enum.drop(op.get_bind())
