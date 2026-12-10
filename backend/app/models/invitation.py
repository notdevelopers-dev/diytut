import enum
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.models.base import Base


class InvitationStatusEnum(enum.StrEnum):
    pending = enum.auto()
    # Запрошений прийняв запрошення і став учасником
    accepted = enum.auto()
    # Запрошений відмовився
    declined = enum.auto()
    # Організація відкликала запрошення або користувач тим часом став учасником інакше
    # (прийняли його заявку на вступ)
    revoked = enum.auto()


class OrganizationInvitation(Base):
    """Запрошення зареєстрованого користувача до організації: він приймає чи відхиляє його."""

    __tablename__ = "organization_invitations"
    __table_args__ = (
        # Одне запрошення на розгляді від організації до користувача; після відповіді чи
        # відкликання можна запросити знову, тож обмеження часткове
        Index(
            "uq_organization_invitations_pending_organization_user",
            "organization_id",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
        ),
        # Запрошення на розгляді для кабінету організації (давніші першими)
        Index(
            "ix_organization_invitations_organization_pending_created",
            "organization_id",
            "created_at",
            "id",
            postgresql_where=text("status = 'pending'"),
        ),
        # Запрошення на розгляді для самого користувача
        Index(
            "ix_organization_invitations_user_pending_created",
            "user_id",
            "created_at",
            "id",
            postgresql_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    organization_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("organizations.id", ondelete="CASCADE")
    )
    # Запрошення видаленого користувача нікому не потрібні
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    # Роль, яку запрошений отримає; NULL — базова «Учасник», зокрема коли обрану роль
    # видалили, поки запрошення чекало (як і учасники видаленої ролі)
    role_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("organization_roles.id", ondelete="SET NULL")
    )
    invited_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL")
    )
    status: Mapped[InvitationStatusEnum] = mapped_column(default=InvitationStatusEnum.pending)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Коли запрошений відповів або запрошення відкликали
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    organization = relationship("Organization")
    user = relationship("User", foreign_keys=[user_id])
    inviter = relationship("User", foreign_keys=[invited_by])
    role = relationship("OrganizationRole")
