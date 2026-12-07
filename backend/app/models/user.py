import enum
from datetime import date, datetime

from sqlalchemy import BigInteger, CheckConstraint, Date, DateTime, ForeignKey, Text, false
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.models.base import Base


class GenderEnum(enum.StrEnum):
    male = enum.auto()
    female = enum.auto()
    prefer_not_to_say = enum.auto()


class RoleEnum(enum.StrEnum):
    user = enum.auto()
    admin = enum.auto()


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        # Телефон і дату народження видалення акаунта стирає; в активного акаунта вони є
        CheckConstraint(
            "deleted_at IS NOT NULL OR (phone IS NOT NULL AND birth_date IS NOT NULL)",
            name="active_user_details",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    google_sub: Mapped[str | None] = mapped_column(Text, unique=True)
    email: Mapped[str] = mapped_column(Text, unique=True)
    first_name: Mapped[str | None] = mapped_column(Text)  # Може бути NULL до завершення онбордингу
    last_name: Mapped[str] = mapped_column(Text)
    patronymic: Mapped[str | None] = mapped_column(Text)
    nickname: Mapped[str | None] = mapped_column(Text, unique=True)
    # NULL лише у видаленого акаунта (ck_users_active_user_details)
    phone: Mapped[str | None] = mapped_column(Text)
    birth_date: Mapped[date | None] = mapped_column(Date)
    gender: Mapped[GenderEnum] = mapped_column(default=GenderEnum.prefer_not_to_say)
    city_id: Mapped[int | None] = mapped_column(ForeignKey("cities.id"))
    bio: Mapped[str | None] = mapped_column(Text)
    platform_role: Mapped[RoleEnum] = mapped_column(default=RoleEnum.user)

    parental_consent: Mapped[bool] = mapped_column(default=False, server_default=false())
    terms_consent_date: Mapped[date] = mapped_column(Date, server_default=func.current_date())
    personal_data_consent_date: Mapped[date] = mapped_column(
        Date, server_default=func.current_date()
    )

    profile_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Прапорець видалення акаунта (R-05): рядок лишається, щоб години, відгуки й журнали
    # зберегли зв'язок, але персональні дані стерто, а сесії такого акаунта недійсні
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    city = relationship("City")
    organizations = relationship("OrganizationMember", back_populates="user")
