import enum
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Text,
    UniqueConstraint,
    desc,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class OrgStatusEnum(enum.StrEnum):
    pending = enum.auto()
    approved = enum.auto()
    rejected = enum.auto()
    blocked = enum.auto()


class OrgAvatarEnum(enum.StrEnum):
    """Аватарка організації: одна з базових іконок, які малює фронтенд (завантажених файлів
    немає). truck — іконка організації з макета, її мають організації, що не обирали іншої."""

    truck = enum.auto()
    heart = enum.auto()
    home = enum.auto()
    paw = enum.auto()
    leaf = enum.auto()
    book = enum.auto()
    medical = enum.auto()
    people = enum.auto()
    shield = enum.auto()
    box = enum.auto()


class OrgMemberRoleEnum(enum.StrEnum):
    """Ключ вбудованої ролі: такі ролі є в кожній організації (organization_roles.system_key).

    owner — власник: усі права, роль не змінюється й не видаляється, призначити її не можна.
    admin — стартова роль організатора; member — базова роль нових учасників, і до неї
    переходять учасники ролі, яку видалили. Назву й права обох можна змінювати, але не видаляти.
    """

    owner = enum.auto()
    admin = enum.auto()
    member = enum.auto()


class OrgPermissionEnum(enum.StrEnum):
    """Право в організації (задача 508); набір прав має кожна роль.

    Зберігається як text[] з CHECK-обмеженням: нове право потребує міграції, що оновлює
    ck_organization_roles_permissions_known.
    """

    # Змінювати профіль організації
    edit_organization = enum.auto()
    # Бачити й розглядати заявки на вступ і на проєкти, керувати ігнором
    review_requests = enum.auto()
    # Керувати учасниками: видаляти їх з організації (задача 505)
    manage_members = enum.auto()
    # Створювати, змінювати й видаляти ролі та призначати їх учасникам
    assign_roles = enum.auto()
    # Створювати, змінювати й публікувати проєкти
    manage_projects = enum.auto()
    # Скасовувати проєкти (задача 403)
    cancel_projects = enum.auto()
    # Підтверджувати участь і нараховувати години
    credit_hours = enum.auto()
    # Залишати відгуки про волонтерів від імені організації (задача 601)
    leave_reviews = enum.auto()


_KNOWN_PERMISSIONS_SQL = ", ".join(f"'{permission.value}'" for permission in OrgPermissionEnum)
ALL_PERMISSIONS = frozenset(OrgPermissionEnum)


class Organization(Base):
    __tablename__ = "organizations"
    __table_args__ = (
        # Публічний каталог (approved, нові спершу)
        Index("ix_organizations_status_created_at_id", "status", desc("created_at"), desc("id")),
        # Адмінка за статусом: нові подачі спершу
        Index(
            "ix_organizations_status_submitted_at_id", "status", desc("submitted_at"), desc("id")
        ),
        # Публічний каталог із фільтром за містом
        Index(
            "ix_organizations_approved_city_created_at_id",
            "city_id",
            desc("created_at"),
            desc("id"),
            postgresql_where=text("status = 'approved'"),
        ),
        # Адмінка без фільтра статусу (нові подачі спершу, зворотне сканування)
        Index("ix_organizations_submitted_at_id", "submitted_at", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    email: Mapped[str] = mapped_column(Text)
    phone: Mapped[str] = mapped_column(Text)
    city_id: Mapped[int] = mapped_column(ForeignKey("cities.id"))
    description: Mapped[str | None] = mapped_column(Text)
    # Необов'язковий; кілька NULL не порушують унікальність
    edrpou: Mapped[str | None] = mapped_column(Text, unique=True)
    # Сайт і сторінки в соцмережах допомагають адміністратору перевірити організацію (задача 509)
    website: Mapped[str | None] = mapped_column(Text)
    social_links: Mapped[list[str]] = mapped_column(
        ARRAY(Text), default=list, server_default=text("'{}'")
    )
    status: Mapped[OrgStatusEnum] = mapped_column(default=OrgStatusEnum.pending)
    avatar: Mapped[OrgAvatarEnum] = mapped_column(
        default=OrgAvatarEnum.truck, server_default=OrgAvatarEnum.truck.value
    )

    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_comment: Mapped[str | None] = mapped_column(Text)
    # Причина блокування для учасників організації; є лише в статусі blocked (задача 510)
    blocked_reason: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Коли організацію востаннє подали на перевірку: під час створення, а після повторної
    # подачі відхиленої (задача 509) — час цієї подачі. За ним адмінка ставить заявки в чергу
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    city = relationship("City")
    creator = relationship("User", foreign_keys=[created_by])
    reviewer = relationship("User", foreign_keys=[reviewed_by])
    members = relationship("OrganizationMember", back_populates="organization")
    roles = relationship("OrganizationRole", back_populates="organization")
    projects = relationship("Project", back_populates="organization")


class OrganizationRole(Base):
    """Роль в організації: назва й набір прав. Кожен учасник має рівно одну роль."""

    __tablename__ = "organization_roles"
    __table_args__ = (
        # Ціль складеного зовнішнього ключа organization_members: роль учасника — з його ж
        # організації
        UniqueConstraint("organization_id", "id"),
        # Кожна вбудована роль — одна на організацію
        Index(
            "uq_organization_roles_organization_id_system_key",
            "organization_id",
            "system_key",
            unique=True,
            postgresql_where=text("system_key IS NOT NULL"),
        ),
        # Назви не повторюються в межах організації без урахування регістру
        Index(
            "uq_organization_roles_organization_id_name",
            "organization_id",
            func.lower(text("name")),
            unique=True,
        ),
        CheckConstraint(
            f"permissions <@ ARRAY[{_KNOWN_PERMISSIONS_SQL}]::text[]",
            name="permissions_known",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    organization_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("organizations.id"))
    name: Mapped[str] = mapped_column(Text)
    # Ключ вбудованої ролі; NULL — роль, яку створила сама організація
    system_key: Mapped[OrgMemberRoleEnum | None] = mapped_column()
    # Для власника не зберігаються: він має всі права, зокрема й ті, що з'являться згодом
    permissions: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    organization = relationship("Organization", back_populates="roles")

    @property
    def is_owner(self) -> bool:
        return self.system_key == OrgMemberRoleEnum.owner

    @property
    def effective_permissions(self) -> frozenset[OrgPermissionEnum]:
        if self.is_owner:
            return ALL_PERMISSIONS
        return frozenset(OrgPermissionEnum(permission) for permission in self.permissions)

    def grants(self, permission: OrgPermissionEnum) -> bool:
        return permission in self.effective_permissions


class OrganizationMember(Base):
    __tablename__ = "organization_members"
    __table_args__ = (
        # Складений ключ: роль учасника не може належати іншій організації
        ForeignKeyConstraint(
            ["organization_id", "role_id"],
            ["organization_roles.organization_id", "organization_roles.id"],
        ),
    )

    organization_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("organizations.id"), primary_key=True
    )
    # Користувач може належати до кількох організацій. Індекс — для пошуку членств
    # користувача: первинний ключ починається з organization_id і тут не допомагає
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), primary_key=True, index=True
    )

    # Індекс — для переносу учасників видаленої ролі й перевірки ключа під час видалення
    role_id: Mapped[int] = mapped_column(BigInteger, index=True)

    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    organization = relationship("Organization", back_populates="members")
    # Синхронізується лише role_id: organization_id задає зв'язок з організацією
    role = relationship(
        "OrganizationRole",
        primaryjoin="OrganizationMember.role_id == OrganizationRole.id",
        foreign_keys=[role_id],
    )
    user = relationship("User", back_populates="organizations")
