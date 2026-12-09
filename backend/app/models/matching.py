"""Підбір волонтерів і проєктів свайпами, як у застосунках знайомств.

Волонтер гортає стрічку проєктів: «так» — це звичайна заявка на проєкт (join_requests),
«ні» — пропуск (project_skips). Організація гортає волонтерів, що погодилися отримувати
пропозиції (users.open_to_offers): «так» — запрошення на проєкт (project_invitations),
«ні» — пропуск (volunteer_skips). Метч — схвалена заявка: її дає рішення організації щодо
заявки або прийняте волонтером запрошення.
"""

import enum
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, Text, UniqueConstraint, desc
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.models.base import Base


class ProjectSkip(Base):
    """Волонтер пропустив проєкт у стрічці: більше його там не бачить.

    Пропущений проєкт організація теж не бачить у стрічці волонтерів: «ні» з боку волонтера
    не дає їй запросити його на цей проєкт.
    """

    __tablename__ = "project_skips"

    # Пропуски без волонтера чи проєкту нікому не потрібні
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # Індекс — для каскадного видалення разом із проєктом і перевірки в стрічці організації
    project_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class VolunteerSkip(Base):
    """Організація пропустила волонтера в стрічці для одного свого проєкту."""

    __tablename__ = "volunteer_skips"

    project_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    # Пропуск лишається й після видалення акаунта того, хто пропустив
    skipped_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class InvitationStatusEnum(enum.StrEnum):
    # Волонтер ще не відповів
    pending = enum.auto()
    # Волонтер погодився: у тій самій транзакції з'явилася схвалена заявка на проєкт
    accepted = enum.auto()
    # Волонтер відмовився: сповіщення організації немає, статус видно лише в списку запрошень
    declined = enum.auto()


class ProjectInvitation(Base):
    """Запрошення організації волонтеру на проєкт («так» організації в стрічці волонтерів)."""

    __tablename__ = "project_invitations"
    __table_args__ = (
        # Одне запрошення на проєкт: відмову не обійти повторним запрошенням. Ім'я задане явно:
        # конвенція бере лише перший стовпець і дала б оманливе uq_project_invitations_project_id
        UniqueConstraint("project_id", "user_id", name="uq_project_invitations_project_id_user_id"),
        # Запрошення волонтера, нові першими
        Index("ix_project_invitations_user_created_id", "user_id", desc("created_at"), desc("id")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    # Запрошення без проєкту чи волонтера нікому не потрібне. Список запрошень проєкту
    # обслуговує унікальне обмеження: воно починається з project_id
    project_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("projects.id", ondelete="CASCADE")
    )
    # Організація проєкту: доступ до картки волонтера перевіряється за організацією
    organization_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("organizations.id"))
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    # Хто з організації запросив; після видалення його акаунта запрошення лишається
    invited_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    message: Mapped[str | None] = mapped_column(Text)
    status: Mapped[InvitationStatusEnum] = mapped_column(default=InvitationStatusEnum.pending)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    user = relationship("User", foreign_keys=[user_id])
    project = relationship("Project")
    organization = relationship("Organization")
