"""add organization links and review notifications

Сайт і соцмережі організації та сповіщення адміністраторам платформи про нову й повторну
заявку на перевірку (задача 509).

Revision ID: b84f35a842d1
Revises: b778b1290f46
Create Date: 2026-11-29 12:30:02.047478

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "b84f35a842d1"
down_revision: str | Sequence[str] | None = "b778b1290f46"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Порядок — як у моделі (це перевіряє test_db_enum_matches_model): кожне після попереднього
NEW_NOTIFICATION_TYPES = (
    ("organization_submitted", "organization_rejected"),
    ("organization_resubmitted", "organization_submitted"),
)


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("organizations", sa.Column("website", sa.Text(), nullable=True))
    op.add_column(
        "organizations",
        sa.Column(
            "social_links",
            postgresql.ARRAY(sa.Text()),
            server_default=sa.text("'{}'"),
            nullable=False,
        ),
    )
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

    op.drop_column("organizations", "social_links")
    op.drop_column("organizations", "website")
