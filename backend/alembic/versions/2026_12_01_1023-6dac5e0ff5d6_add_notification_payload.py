"""add notification payload

id пов'язаних об'єктів і причина рішення в сповіщеннях (задача 507): з type і payload шлях
будує фронтенд, тож збережені сповіщення не застаріють після зміни маршрутів. Для наявних
сповіщень payload відновлюється з link. Організаціям замість review_available тепер
надсилається volunteer_review_available.

Revision ID: 6dac5e0ff5d6
Revises: 821960532bec
Create Date: 2026-12-01 10:23:58.206128

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "6dac5e0ff5d6"
down_revision: str | Sequence[str] | None = "821960532bec"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW_TYPE = "volunteer_review_available"
# Шлях, за яким review_available вело організацію (на волонтера — /projects/{id})
ORGANIZATION_REVIEW_LINK = "/organization/projects/%/attendances%"


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "notifications",
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        op.f("ck_notifications_payload_is_object"),
        "notifications",
        "jsonb_typeof(payload) = 'object'",
    )

    # Нове значення використовується нижче, а в тій самій транзакції, де його додали, Postgres
    # цього не дозволяє: тож ADD VALUE — в окремій, уже зафіксованій транзакції. Порядок —
    # як у моделі (це перевіряє test_db_enum_matches_model)
    with op.get_context().autocommit_block():
        op.execute(
            f"ALTER TYPE notificationtypeenum ADD VALUE IF NOT EXISTS '{NEW_TYPE}' "
            "AFTER 'review_available'"
        )
    op.execute(
        sa.text(
            f"UPDATE notifications SET type = '{NEW_TYPE}' "
            "WHERE type = 'review_available' AND link LIKE :link"
        ).bindparams(link=ORGANIZATION_REVIEW_LINK)
    )

    # payload наявних сповіщень — з link: organization_id з ?organization_id= чи
    # /organizations/{id}, project_id з /projects/{id}. join_request_id і причини в link
    # немає, тож у старих сповіщень їх не буде; причина лишається в message
    op.execute(
        r"""
        UPDATE notifications SET payload = jsonb_strip_nulls(jsonb_build_object(
            'organization_id', COALESCE(
                substring(link FROM '[?&]organization_id=(\d+)'),
                substring(link FROM '^/organizations/(\d+)$')
            )::bigint,
            'project_id', substring(link FROM '/projects/(\d+)')::bigint
        ))
        WHERE link IS NOT NULL
        """
    )
    # Для сповіщень про проєкт — і його організація, як у нових сповіщеннях
    op.execute(
        """
        UPDATE notifications AS n
        SET payload = n.payload || jsonb_build_object('organization_id', p.organization_id)
        FROM projects AS p
        WHERE p.id = (n.payload ->> 'project_id')::bigint
          AND NOT n.payload ? 'organization_id'
        """
    )


def downgrade() -> None:
    """Downgrade schema."""
    bind = op.get_bind()
    # У старій схемі організації отримували review_available
    op.execute(
        f"UPDATE notifications SET type = 'review_available' WHERE type::text = '{NEW_TYPE}'"
    )
    # Значення з enum Postgres не видаляє: тип перестворюємо. Решту значень беремо з БД, а не
    # фіксуємо тут: паралельні гілки додають свої типи
    old_types = [
        value
        for value in bind.execute(
            sa.text("SELECT unnest(enum_range(NULL::notificationtypeenum))::text")
        ).scalars()
        if value != NEW_TYPE
    ]
    op.execute("ALTER TYPE notificationtypeenum RENAME TO notificationtypeenum_old")
    sa.Enum(*old_types, name="notificationtypeenum").create(bind)
    op.execute(
        "ALTER TABLE notifications ALTER COLUMN type TYPE notificationtypeenum "
        "USING type::text::notificationtypeenum"
    )
    op.execute("DROP TYPE notificationtypeenum_old")

    op.drop_constraint(op.f("ck_notifications_payload_is_object"), "notifications", type_="check")
    op.drop_column("notifications", "payload")
