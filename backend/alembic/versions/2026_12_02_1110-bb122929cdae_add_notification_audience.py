"""add notification audience

Кому адресоване сповіщення (issue #74): audience_organization_id — NULL для особистого
(профіль волонтера) чи id організації, у кабінеті якої воно показується. Досі фронтенд
вгадував це за списком типів. Наявним сповіщенням адресат відновлюється з типу й payload.

Застарілий link (готовий шлях на фронтенді) прибрано: фронтенд будує шлях з type і payload
(задача 507). Відкат відновлює link з type і payload.

Revision ID: bb122929cdae
Revises: 30b04cfb6e51
Create Date: 2026-12-02 11:10:35.389400

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "bb122929cdae"
down_revision: str | Sequence[str] | None = "30b04cfb6e51"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Типи, які надсилаються учасникам організації від її імені; решта — особисті
ORGANIZATION_TYPES = (
    "join_request_received",
    "join_request_cancelled",
    "volunteer_review_available",
    "member_role_changed",
    "organization_approved",
    "organization_rejected",
    "organization_blocked",
    "organization_unblocked",
    "project_hidden",
    "project_unhidden",
    "project_photo_removed",
)
# project_deleted отримували і організація, і волонтери; версію для організації видно з тексту.
# Шаблон береться одразу після назви проєкту («…») аж до «Питання:»: назву обирає
# організація, тож коротша фраза могла б випадково трапитися й у ній
ORGANIZATION_PROJECT_DELETED = "%» разом із заявками, участю й відгуками. Питання:%"


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "notifications", sa.Column("audience_organization_id", sa.BigInteger(), nullable=True)
    )
    op.create_foreign_key(
        op.f("fk_notifications_audience_organization_id_organizations"),
        "notifications",
        "organizations",
        ["audience_organization_id"],
        ["id"],
        ondelete="CASCADE",
    )
    # Лічильник непрочитаних групує за кабінетом: стовпець — в індекс, щоб не читати таблицю
    op.drop_index(op.f("ix_notifications_user_id_is_read"), table_name="notifications")
    op.create_index(
        "ix_notifications_user_unread_audience",
        "notifications",
        ["user_id", "is_read", "audience_organization_id"],
    )

    # Кабінет — усім сповіщенням організації, навіть якщо адресат уже не її учасник: такі API
    # не віддає (лише організацій, де користувач учасник зараз), як і сповіщення кабінету,
    # що лишились би після виходу. Особистими вони вели б у кабінет, якого не відкрити.
    # Не видаляємо: відкат повертає все як було. Організація має існувати (зовнішній ключ)
    op.execute(
        sa.text(
            """
            UPDATE notifications AS n
            SET audience_organization_id = o.id
            FROM organizations AS o
            WHERE o.id = (n.payload ->> 'organization_id')::bigint
              AND (
                n.type::text IN :organization_types
                OR (n.type::text = 'project_deleted' AND n.message LIKE :project_deleted)
              )
            """
        ).bindparams(
            sa.bindparam("organization_types", ORGANIZATION_TYPES, expanding=True),
            project_deleted=ORGANIZATION_PROJECT_DELETED,
        )
    )

    op.drop_column("notifications", "link")


def downgrade() -> None:
    """Downgrade schema."""
    op.add_column("notifications", sa.Column("link", sa.TEXT(), autoincrement=False, nullable=True))
    # Шляхи, які бекенд писав у link до цієї міграції (README, «Куди веде сповіщення»).
    # Конкатенація з NULL дає NULL, тож без потрібного id посилання просто немає
    op.execute(
        """
        UPDATE notifications SET link = CASE
            WHEN type::text IN ('join_request_received', 'join_request_cancelled')
                AND payload ? 'project_id'
                THEN '/organization/projects/' || (payload ->> 'project_id')
                    || '/join-requests?organization_id=' || (payload ->> 'organization_id')
            WHEN type::text = 'join_request_received'
                THEN '/organization/join-requests?organization_id='
                    || (payload ->> 'organization_id')
            WHEN type::text IN ('join_request_accepted', 'join_request_rejected')
                AND payload ? 'project_id'
                THEN '/projects/' || (payload ->> 'project_id')
            WHEN type::text IN ('join_request_accepted', 'join_request_rejected', 'member_removed')
                THEN '/organizations/' || (payload ->> 'organization_id')
            WHEN type::text IN (
                'project_updated', 'project_cancelled', 'hours_credited', 'review_available',
                'project_hidden', 'project_unhidden', 'project_photo_removed'
            )
                THEN '/projects/' || (payload ->> 'project_id')
            WHEN type::text = 'volunteer_review_available'
                THEN '/organization/projects/' || (payload ->> 'project_id')
                    || '/attendances?organization_id=' || (payload ->> 'organization_id')
            WHEN type::text IN (
                'member_role_changed', 'organization_approved',
                'organization_blocked', 'organization_unblocked'
            )
                THEN '/organization?organization_id=' || (payload ->> 'organization_id')
            WHEN type::text = 'organization_rejected'
                THEN '/organization/edit?organization_id=' || (payload ->> 'organization_id')
            WHEN type::text IN ('organization_submitted', 'organization_resubmitted')
                THEN '/admin?organization_id=' || (payload ->> 'organization_id')
        END
        """
    )

    op.drop_index("ix_notifications_user_unread_audience", table_name="notifications")
    op.create_index(
        op.f("ix_notifications_user_id_is_read"), "notifications", ["user_id", "is_read"]
    )
    op.drop_constraint(
        op.f("fk_notifications_audience_organization_id_organizations"),
        "notifications",
        type_="foreignkey",
    )
    op.drop_column("notifications", "audience_organization_id")
