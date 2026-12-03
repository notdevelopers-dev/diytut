"""Add project cover photo and its removal by a platform admin

Revision ID: 33e80de69611
Revises: 6dac5e0ff5d6
Create Date: 2026-11-22 10:02:01.547199

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "33e80de69611"
down_revision: str | Sequence[str] | None = "6dac5e0ff5d6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PHOTO_REMOVED = "project_photo_removed"
# Значення, що додаються: (тип enum, таблиця й стовпець, що його використовують, після якого)
NEW_ENUM_VALUES = (
    ("notificationtypeenum", "notifications", "type", "project_deleted"),
    ("adminactionenum", "admin_actions", "action", "project_deleted"),
)


def upgrade() -> None:
    """Upgrade schema."""
    # Шлях до файлу обкладинки відносно MEDIA_ROOT (R-13)
    op.add_column("projects", sa.Column("cover_key", sa.Text(), nullable=True))
    # Нові значення enum автогенерація не бачить. У цій самій транзакції вони не
    # використовуються, тож ADD VALUE тут безпечний. Порядок значень у БД — як у моделях
    # (для сповіщень це перевіряє test_db_enum_matches_model): після видалення проєкту
    for enum_name, _table, _column, after in NEW_ENUM_VALUES:
        op.execute(
            f"ALTER TYPE {enum_name} ADD VALUE IF NOT EXISTS '{PHOTO_REMOVED}' AFTER '{after}'"
        )


def downgrade() -> None:
    """Downgrade schema."""
    bind = op.get_bind()
    for enum_name, table, column, _after in NEW_ENUM_VALUES:
        # Записам про видалення фото в старій схемі немає відповідника. Порівняння як тексту:
        # порівняння з enum впало б, якби значення в типі вже не було
        op.execute(f"DELETE FROM {table} WHERE {column}::text = '{PHOTO_REMOVED}'")
        # Значення з enum Postgres не видаляє: тип перестворюємо. Решту значень беремо з БД,
        # а не фіксуємо тут: паралельні гілки додають свої
        old_values = [
            value
            for value in bind.execute(
                sa.text(f"SELECT unnest(enum_range(NULL::{enum_name}))::text")
            ).scalars()
            if value != PHOTO_REMOVED
        ]
        op.execute(f"ALTER TYPE {enum_name} RENAME TO {enum_name}_old")
        sa.Enum(*old_values, name=enum_name).create(bind)
        op.execute(
            f"ALTER TABLE {table} ALTER COLUMN {column} TYPE {enum_name} "
            f"USING {column}::text::{enum_name}"
        )
        op.execute(f"DROP TYPE {enum_name}_old")

    # Самі файли в MEDIA_ROOT лишаються: міграція змінює лише схему
    op.drop_column("projects", "cover_key")
