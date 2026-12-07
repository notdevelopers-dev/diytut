import enum
from datetime import date, datetime

from sqlalchemy import BigInteger, CheckConstraint, Date, DateTime, ForeignKey, Text, false, text
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.models.base import Base
from app.models.project import ProjectCategoryEnum


class GenderEnum(enum.StrEnum):
    male = enum.auto()
    female = enum.auto()
    prefer_not_to_say = enum.auto()


class RoleEnum(enum.StrEnum):
    user = enum.auto()
    admin = enum.auto()


class AvailabilityEnum(enum.StrEnum):
    """Коли волонтеру зазвичай зручно долучатися (R-03).

    Зберігається як text[] з CHECK-обмеженням: новий елемент потребує міграції, що оновлює
    ck_users_availability_known. Значень лише три, тож назви українською тримає фронтенд.
    """

    weekday_daytime = enum.auto()
    weekday_evenings = enum.auto()
    weekends = enum.auto()


# Інтереси — сфери проєктів (ProjectCategoryEnum), які волонтеру цікаві. Обмеження, щоб
# інтереси розповідали про людину, а не дублювали весь перелік сфер
MAX_USER_INTERESTS = 5

_KNOWN_INTERESTS_SQL = ", ".join(f"'{category}'" for category in ProjectCategoryEnum)
_KNOWN_AVAILABILITY_SQL = ", ".join(f"'{slot}'" for slot in AvailabilityEnum)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(f"cardinality(interests) <= {MAX_USER_INTERESTS}", name="interests_count"),
        CheckConstraint(
            f"interests <@ ARRAY[{_KNOWN_INTERESTS_SQL}]::text[]", name="interests_known"
        ),
        CheckConstraint(
            f"availability <@ ARRAY[{_KNOWN_AVAILABILITY_SQL}]::text[]",
            name="availability_known",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    google_sub: Mapped[str | None] = mapped_column(Text, unique=True)
    email: Mapped[str] = mapped_column(Text, unique=True)
    first_name: Mapped[str | None] = mapped_column(Text)  # Може бути NULL до завершення онбордингу
    last_name: Mapped[str] = mapped_column(Text)
    patronymic: Mapped[str | None] = mapped_column(Text)
    nickname: Mapped[str | None] = mapped_column(Text, unique=True)
    phone: Mapped[str] = mapped_column(Text)
    birth_date: Mapped[date] = mapped_column(Date)
    gender: Mapped[GenderEnum] = mapped_column(default=GenderEnum.prefer_not_to_say)
    city_id: Mapped[int | None] = mapped_column(ForeignKey("cities.id"))
    bio: Mapped[str | None] = mapped_column(Text)
    # Необов'язкові поля анкети (R-03): порожній масив — волонтер нічого не вказав
    interests: Mapped[list[str]] = mapped_column(
        ARRAY(Text), default=list, server_default=text("'{}'")
    )
    availability: Mapped[list[str]] = mapped_column(
        ARRAY(Text), default=list, server_default=text("'{}'")
    )
    platform_role: Mapped[RoleEnum] = mapped_column(default=RoleEnum.user)

    parental_consent: Mapped[bool] = mapped_column(default=False, server_default=false())
    terms_consent_date: Mapped[date] = mapped_column(Date, server_default=func.current_date())
    personal_data_consent_date: Mapped[date] = mapped_column(
        Date, server_default=func.current_date()
    )

    profile_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    city = relationship("City")
    organizations = relationship("OrganizationMember", back_populates="user")
