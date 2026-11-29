"""add organization roles and permissions

Ролі учасників замість фіксованого enum (задача 508): у кожній організації вбудовані
ролі «Власник», «Адміністратор», «Учасник» і власні ролі з набором прав. Наявні учасники
отримують вбудовану роль, що відповідає їхній старій.

Revision ID: 0288e417c1ea
Revises: c4d1e8a92f57
Create Date: 2026-11-29 11:51:01.558041

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0288e417c1ea"
down_revision: str | Sequence[str] | None = "c4d1e8a92f57"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Тип уже є: ним був стовпець organization_members.role, тепер це ключ вбудованої ролі
ROLE_KEY = postgresql.ENUM("owner", "admin", "member", name="orgmemberroleenum", create_type=False)

PERMISSIONS = (
    "edit_organization",
    "review_requests",
    "manage_members",
    "assign_roles",
    "manage_projects",
    "cancel_projects",
    "credit_hours",
    "leave_reviews",
)
# Адміністратор зберігає те, що міг і раніше (профіль, заявки, проєкти, години), плюс
# скасування проєктів і відгуки; учасниками й ролями за замовчуванням керує лише власник
ADMIN_PERMISSIONS = (
    "edit_organization",
    "review_requests",
    "manage_projects",
    "cancel_projects",
    "credit_hours",
    "leave_reviews",
)


def _text_array(values: Sequence[str]) -> str:
    return "ARRAY[" + ", ".join(f"'{value}'" for value in values) + "]::text[]"


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "organization_roles",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("organization_id", sa.BigInteger(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("system_key", ROLE_KEY, nullable=True),
        sa.Column("permissions", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            f"permissions <@ {_text_array(PERMISSIONS)}",
            name=op.f("ck_organization_roles_permissions_known"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=op.f("fk_organization_roles_organization_id_organizations"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_organization_roles")),
        sa.UniqueConstraint(
            "organization_id", "id", name=op.f("uq_organization_roles_organization_id")
        ),
    )
    op.create_index(
        "uq_organization_roles_organization_id_name",
        "organization_roles",
        ["organization_id", sa.literal_column("lower(name)")],
        unique=True,
    )
    op.create_index(
        "uq_organization_roles_organization_id_system_key",
        "organization_roles",
        ["organization_id", "system_key"],
        unique=True,
        postgresql_where=sa.text("system_key IS NOT NULL"),
    )

    # Вбудовані ролі для кожної наявної організації. Права власника не зберігаються:
    # він має всі
    op.execute(
        f"""
        INSERT INTO organization_roles (organization_id, name, system_key, permissions)
        SELECT o.id, r.name, r.system_key::orgmemberroleenum, r.permissions
        FROM organizations o
        CROSS JOIN (VALUES
            ('Власник', 'owner', ARRAY[]::text[]),
            ('Адміністратор', 'admin', {_text_array(ADMIN_PERMISSIONS)}),
            ('Учасник', 'member', ARRAY[]::text[])
        ) AS r (name, system_key, permissions)
        """
    )

    # Учасник отримує вбудовану роль зі своїм старим ключем; NOT NULL — після заповнення
    op.add_column("organization_members", sa.Column("role_id", sa.BigInteger(), nullable=True))
    op.execute(
        """
        UPDATE organization_members m
        SET role_id = r.id
        FROM organization_roles r
        WHERE r.organization_id = m.organization_id AND r.system_key = m.role
        """
    )
    op.alter_column("organization_members", "role_id", nullable=False)
    op.create_index(
        op.f("ix_organization_members_role_id"), "organization_members", ["role_id"], unique=False
    )
    op.create_foreign_key(
        op.f("fk_organization_members_organization_id_organization_roles"),
        "organization_members",
        "organization_roles",
        ["organization_id", "role_id"],
        ["organization_id", "id"],
    )
    op.drop_column("organization_members", "role")


def downgrade() -> None:
    """Downgrade schema."""
    op.add_column(
        "organization_members",
        sa.Column("role", ROLE_KEY, autoincrement=False, nullable=True),
    )
    # Власні ролі в старій схемі не виразити: їхні учасники стають звичайними member
    op.execute(
        """
        UPDATE organization_members m
        SET role = COALESCE(r.system_key, 'member')
        FROM organization_roles r
        WHERE r.id = m.role_id
        """
    )
    op.alter_column("organization_members", "role", nullable=False)
    op.drop_constraint(
        op.f("fk_organization_members_organization_id_organization_roles"),
        "organization_members",
        type_="foreignkey",
    )
    op.drop_index(op.f("ix_organization_members_role_id"), table_name="organization_members")
    op.drop_column("organization_members", "role_id")
    op.drop_index(
        "uq_organization_roles_organization_id_system_key",
        table_name="organization_roles",
        postgresql_where=sa.text("system_key IS NOT NULL"),
    )
    op.drop_index("uq_organization_roles_organization_id_name", table_name="organization_roles")
    op.drop_table("organization_roles")
