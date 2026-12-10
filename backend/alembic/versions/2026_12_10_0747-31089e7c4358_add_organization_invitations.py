"""Add organization invitations and their notification types

Revision ID: 31089e7c4358
Revises: bb122929cdae
Create Date: 2026-12-10 07:47:50.055948

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "31089e7c4358"
down_revision: str | Sequence[str] | None = "bb122929cdae"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Нові типи сповіщень, у порядку моделі; перший стає після project_photo_removed
NEW_NOTIFICATION_TYPES = (
    "organization_invitation_received",
    "organization_invitation_accepted",
    "organization_invitation_declined",
)
LAST_NOTIFICATION_TYPE = "project_photo_removed"


def upgrade() -> None:
    """Upgrade schema."""
    # Нові значення enum автогенерація не бачить. У цій самій транзакції вони не
    # використовуються, тож ADD VALUE тут безпечний. Порядок значень у БД — як у моделі
    # (це перевіряє test_db_enum_matches_model)
    after = LAST_NOTIFICATION_TYPE
    for value in NEW_NOTIFICATION_TYPES:
        op.execute(
            f"ALTER TYPE notificationtypeenum ADD VALUE IF NOT EXISTS '{value}' AFTER '{after}'"
        )
        after = value

    op.create_table(
        "organization_invitations",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("organization_id", sa.BigInteger(), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("role_id", sa.BigInteger(), nullable=True),
        sa.Column("invited_by", sa.BigInteger(), nullable=True),
        sa.Column(
            "status",
            sa.Enum("pending", "accepted", "declined", "revoked", name="invitationstatusenum"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["invited_by"],
            ["users.id"],
            name=op.f("fk_organization_invitations_invited_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_organization_invitations_organization_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["role_id"],
            ["organization_roles.id"],
            name=op.f("fk_organization_invitations_role_id_organization_roles"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_organization_invitations_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_organization_invitations")),
    )
    op.create_index(
        "ix_organization_invitations_organization_pending_created",
        "organization_invitations",
        ["organization_id", "created_at", "id"],
        unique=False,
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.create_index(
        "ix_organization_invitations_user_pending_created",
        "organization_invitations",
        ["user_id", "created_at", "id"],
        unique=False,
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.create_index(
        "uq_organization_invitations_pending_organization_user",
        "organization_invitations",
        ["organization_id", "user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        "uq_organization_invitations_pending_organization_user",
        table_name="organization_invitations",
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.drop_index(
        "ix_organization_invitations_user_pending_created",
        table_name="organization_invitations",
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.drop_index(
        "ix_organization_invitations_organization_pending_created",
        table_name="organization_invitations",
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.drop_table("organization_invitations")
    sa.Enum(name="invitationstatusenum").drop(op.get_bind())

    bind = op.get_bind()
    quoted = ", ".join(f"'{value}'" for value in NEW_NOTIFICATION_TYPES)
    # Сповіщенням про запрошення в старій схемі немає відповідника. Порівняння як тексту:
    # порівняння з enum впало б, якби значення в типі вже не було
    op.execute(f"DELETE FROM notifications WHERE type::text IN ({quoted})")
    # Значення з enum Postgres не видаляє: тип перестворюємо. Решту значень беремо з БД,
    # а не фіксуємо тут: паралельні гілки додають свої
    old_values = [
        value
        for value in bind.execute(
            sa.text("SELECT unnest(enum_range(NULL::notificationtypeenum))::text")
        ).scalars()
        if value not in NEW_NOTIFICATION_TYPES
    ]
    op.execute("ALTER TYPE notificationtypeenum RENAME TO notificationtypeenum_old")
    sa.Enum(*old_values, name="notificationtypeenum").create(bind)
    op.execute(
        "ALTER TABLE notifications ALTER COLUMN type TYPE notificationtypeenum "
        "USING type::text::notificationtypeenum"
    )
    op.execute("DROP TYPE notificationtypeenum_old")
