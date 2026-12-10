from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, Text, desc, func, text
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.organization import OrgAvatarEnum


class OrganizationDraft(Base):
    """Чернетка заявки на створення організації: її бачить і змінює лише автор.

    Окремо від organizations, бо самої організації ще немає: ні ролей, ні учасників, ні
    статусу перевірки, тож чернетка не потрапляє ні в адмінку, ні в перемикач організацій, ні
    в каталог. Обов'язкова лише назва. Подача перевіряє всі поля, створює організацію в
    статусі pending і видаляє чернетку в тій самій транзакції. Код ЄДРПОУ чернетка не займає:
    унікальність перевіряє подача.
    """

    __tablename__ = "organization_drafts"
    __table_args__ = (
        # Чернетки автора: нещодавно змінені першими
        Index(
            "ix_organization_drafts_created_by_updated_at_id",
            "created_by",
            desc("updated_at"),
            desc("id"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    # Чернетки нікому, крім автора, не потрібні: зникають разом з його акаунтом
    created_by: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(Text)
    city_id: Mapped[int | None] = mapped_column(ForeignKey("cities.id"))
    description: Mapped[str | None] = mapped_column(Text)
    edrpou: Mapped[str | None] = mapped_column(Text)
    website: Mapped[str | None] = mapped_column(Text)
    social_links: Mapped[list[str]] = mapped_column(
        ARRAY(Text), default=list, server_default=text("'{}'")
    )
    # Обрана у формі аватарка: подача передає її організації
    avatar: Mapped[OrgAvatarEnum] = mapped_column(
        default=OrgAvatarEnum.truck, server_default=OrgAvatarEnum.truck.value
    )

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
