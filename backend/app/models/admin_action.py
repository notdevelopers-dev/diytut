import enum
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, Text, desc
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.models.base import Base


class AdminActionEnum(enum.StrEnum):
    """Дії адміністратора платформи, що записуються в журнал (задача 510)."""

    organization_approved = enum.auto()
    organization_rejected = enum.auto()
    organization_blocked = enum.auto()
    organization_unblocked = enum.auto()
    project_hidden = enum.auto()
    project_unhidden = enum.auto()
    project_deleted = enum.auto()
    # Видалення обкладинки проєкту, наприклад за скаргою (задача 501)
    project_photo_removed = enum.auto()


class AdminAction(Base):
    """Запис журналу дій адміністратора: хто, що, коли й чому."""

    __tablename__ = "admin_actions"
    __table_args__ = (
        # Журнал у адмін-панелі, свіжіші першими
        Index("ix_admin_actions_created_at_id", desc("created_at"), desc("id")),
        # Журнал однієї організації (картка в адмінці); він же обслуговує ON DELETE SET NULL
        Index(
            "ix_admin_actions_org_created_at_id",
            "organization_id",
            desc("created_at"),
            desc("id"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    # Запис лишається й після видалення акаунта адміністратора
    admin_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL")
    )
    action: Mapped[AdminActionEnum]
    # Організація, якої стосується дія; для дій із проєктом — його організація
    organization_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("organizations.id", ondelete="SET NULL")
    )
    # Без зовнішнього ключа: видалений проєкт лишається в журналі
    project_id: Mapped[int | None] = mapped_column(BigInteger)
    # Назва організації чи проєкту на момент дії: журнал читається й після перейменування
    # чи видалення
    object_name: Mapped[str] = mapped_column(Text)
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    admin = relationship("User")
