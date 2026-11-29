"""add member notification types

Сповіщення учасникам організації про зміну ролі й видалення зі складу (задача 505).

Revision ID: faa6a9221bd9
Revises: 0288e417c1ea
Create Date: 2026-11-29 12:07:41.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "faa6a9221bd9"
down_revision: str | Sequence[str] | None = "0288e417c1ea"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Порядок — як у моделі (це перевіряє test_db_enum_matches_model): кожне після попереднього
NEW_NOTIFICATION_TYPES = (
    ("member_role_changed", "level_up"),
    ("member_removed", "member_role_changed"),
)


def upgrade() -> None:
    """Upgrade schema."""
    # Нові значення автогенерація не бачить. У цій самій транзакції вони не використовуються,
    # тож ADD VALUE тут безпечний
    for value, after in NEW_NOTIFICATION_TYPES:
        op.execute(
            f"ALTER TYPE notificationtypeenum ADD VALUE IF NOT EXISTS '{value}' AFTER '{after}'"
        )


def downgrade() -> None:
    """Downgrade schema."""
    new_values = [value for value, _ in NEW_NOTIFICATION_TYPES]
    # Таким сповіщенням у старій схемі немає відповідника. Порівняння як тексту: порівняння
    # з enum впало б, якби значення в типі вже не було
    for value in new_values:
        op.execute(f"DELETE FROM notifications WHERE type::text = '{value}'")
    # Значення з enum Postgres не видаляє: тип перестворюємо. Решту значень беремо з БД, а не
    # фіксуємо тут: паралельні гілки додають свої типи
    bind = op.get_bind()
    old_types = [
        value
        for value in bind.execute(
            sa.text("SELECT unnest(enum_range(NULL::notificationtypeenum))::text")
        ).scalars()
        if value not in new_values
    ]
    op.execute("ALTER TYPE notificationtypeenum RENAME TO notificationtypeenum_old")
    sa.Enum(*old_types, name="notificationtypeenum").create(bind)
    op.execute(
        "ALTER TABLE notifications ALTER COLUMN type TYPE notificationtypeenum "
        "USING type::text::notificationtypeenum"
    )
    op.execute("DROP TYPE notificationtypeenum_old")
