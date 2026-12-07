"""add user deleted_at flag

Revision ID: b6f255fc93ce
Revises: bb122929cdae
Create Date: 2026-12-07 14:19:03.148383

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b6f255fc93ce"
down_revision: str | Sequence[str] | None = "bb122929cdae"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Прапорець видалення акаунта; телефон і дату народження видалення стирає."""
    op.add_column("users", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.alter_column("users", "phone", existing_type=sa.TEXT(), nullable=True)
    op.alter_column("users", "birth_date", existing_type=sa.DATE(), nullable=True)
    # Autogenerate перевірок не бачить: в активного акаунта телефон і дата народження є
    op.create_check_constraint(
        op.f("ck_users_active_user_details"),
        "users",
        "deleted_at IS NOT NULL OR (phone IS NOT NULL AND birth_date IS NOT NULL)",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_users_active_user_details"), "users", type_="check")
    # Видалені акаунти лишаються знеособленими: NOT NULL потребує заглушок замість стертого
    op.execute("UPDATE users SET phone = '' WHERE phone IS NULL")
    op.execute("UPDATE users SET birth_date = DATE '1900-01-01' WHERE birth_date IS NULL")
    op.alter_column("users", "birth_date", existing_type=sa.DATE(), nullable=False)
    op.alter_column("users", "phone", existing_type=sa.TEXT(), nullable=False)
    op.drop_column("users", "deleted_at")
