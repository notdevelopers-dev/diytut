import re
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationInfo,
    field_validator,
)

from app.errors import ErrorCode, invalid_value
from app.models import AvailabilityEnum, GenderEnum, ProjectCategoryEnum, RoleEnum, User
from app.models.experience import (
    HOURS_STEP,
    ExperienceLevelEnum,
    level_for_hours,
    next_level_info,
)
from app.models.user import MAX_USER_INTERESTS

MIN_AGE = 14
ADULT_AGE = 18
MAX_AGE = 120
# Межі id і чисел у запитах мають відповідати типу колонки: значення, більше за неї,
# asyncpg не зможе передати в БД, і запит упаде з 500 замість 422.
# Найбільше значення integer у PostgreSQL: id міст, offset
MAX_INT32 = 2**31 - 1
# Найбільше значення bigint: id користувачів, організацій, проєктів та решти таблиць
MAX_BIGINT = 2**63 - 1
PHONE_DIGITS = re.compile(r"^(?:\+?38)?0(\d{9})$")
KYIV_TIMEZONE = ZoneInfo("Europe/Kyiv")


def today_kyiv() -> date:
    return datetime.now(KYIV_TIMEZONE).date()


def _empty_to_none(value: object) -> object:
    if isinstance(value, str) and not value.strip():
        return None
    return value


def _normalize_phone(value: object) -> object:
    """Приводить +380 XX XXX XX XX, 380XXXXXXXXX чи 0XXXXXXXXX до вигляду +380XXXXXXXXX."""
    if not isinstance(value, str):
        return value
    compact = re.sub(r"[\s()-]", "", value)
    match = PHONE_DIGITS.match(compact)
    if match is None:
        raise invalid_value(
            ErrorCode.INVALID_PHONE, "Phone must be a Ukrainian number in the +380XXXXXXXXX format"
        )
    return f"+380{match.group(1)}"


def _years_between(born: date, today: date) -> int:
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def _check_age(value: date) -> date:
    age = _years_between(value, today_kyiv())
    if age < MIN_AGE:
        raise invalid_value(
            ErrorCode.UNDER_MIN_AGE, "User must be at least {min_age} years old", min_age=MIN_AGE
        )
    if age > MAX_AGE:
        raise invalid_value(ErrorCode.BIRTH_DATE_UNREALISTIC, "Birth date is not realistic")
    return value


# ʼ (U+02BC) у Unicode — літера, тож вона входить у слова, як і було з \p{L} у шаблоні
_NAME_SEPARATOR = re.compile(r"[ '’-]")
_NICKNAME = re.compile(r"[a-z0-9_.]+")


def _check_person_name(value: str) -> str:
    """Слова з літер будь-якої абетки; між словами — один пробіл, апостроф чи дефіс.

    Власна перевірка замість pattern: pydantic дав би загальний string_pattern_mismatch із
    регулярним виразом у ctx, а фронтенду потрібен код, за яким показати підказку.
    str.isalpha() — це саме літери Unicode (категорія L), а порожнє слово (два роздільники
    поспіль чи роздільник на краю) не проходить.
    """
    if not all(word.isalpha() for word in _NAME_SEPARATOR.split(value)):
        raise invalid_value(
            ErrorCode.INVALID_PERSON_NAME,
            "Only letters, with a single space, apostrophe or hyphen between words",
        )
    return value


def _check_nickname(value: str) -> str:
    if not _NICKNAME.fullmatch(value):
        raise invalid_value(
            ErrorCode.INVALID_NICKNAME, "Only Latin letters, digits, '_' and '.' are allowed"
        )
    return value


PersonName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=100),
    AfterValidator(_check_person_name),
]
# Нікнейм зберігається в нижньому регістрі, тож Taras і taras — один нікнейм
Nickname = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_lower=True, min_length=3, max_length=30),
    AfterValidator(_check_nickname),
]
Phone = Annotated[str, BeforeValidator(_normalize_phone)]
BirthDate = Annotated[date, AfterValidator(_check_age)]
Bio = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
CityId = Annotated[int, Field(gt=0, le=MAX_INT32)]


def _unique_interests(value: list[ProjectCategoryEnum]) -> list[ProjectCategoryEnum]:
    unique = list(dict.fromkeys(value))
    if len(unique) > MAX_USER_INTERESTS:
        raise invalid_value(
            ErrorCode.TOO_MANY_INTERESTS,
            "At most {max_count} interests are allowed",
            max_count=MAX_USER_INTERESTS,
        )
    return unique


def _unique_availability(value: list[AvailabilityEnum]) -> list[AvailabilityEnum]:
    return list(dict.fromkeys(value))


# Інтереси — сфери проєктів зі сталого набору (назви — GET /api/categories), щоб організація
# бачила їх у картці волонтера: вільний текст міг би містити контакти, як біографія
Interests = Annotated[list[ProjectCategoryEnum], AfterValidator(_unique_interests)]
Availability = Annotated[list[AvailabilityEnum], AfterValidator(_unique_availability)]


class RegistrationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    first_name: PersonName
    last_name: PersonName
    patronymic: Annotated[PersonName | None, BeforeValidator(_empty_to_none)] = None
    # Якщо не вказано, генерується автоматично
    nickname: Annotated[Nickname | None, BeforeValidator(_empty_to_none)] = None
    phone: Phone
    birth_date: BirthDate
    gender: GenderEnum = GenderEnum.prefer_not_to_say
    city_id: CityId
    bio: Annotated[Bio | None, BeforeValidator(_empty_to_none)] = None
    parental_consent: bool = Field(default=False, validate_default=True)
    terms_consent: bool = Field(default=False, validate_default=True)
    personal_data_consent: bool = Field(default=False, validate_default=True)

    @field_validator("parental_consent", mode="after")
    @classmethod
    def _validate_parental_consent(cls, value: bool, info: ValidationInfo) -> bool:
        birth_date = info.data.get("birth_date")
        if birth_date is not None:
            age = _years_between(birth_date, today_kyiv())
            if age < ADULT_AGE and not value:
                raise invalid_value(
                    ErrorCode.PARENTAL_CONSENT_REQUIRED,
                    "Parental consent is required for users under {adult_age}",
                    adult_age=ADULT_AGE,
                )
        return value

    @field_validator("terms_consent", mode="after")
    @classmethod
    def _validate_terms_consent(cls, value: bool) -> bool:
        if not value:
            raise invalid_value(ErrorCode.TERMS_CONSENT_REQUIRED, "Consent to terms is required")
        return value

    @field_validator("personal_data_consent", mode="after")
    @classmethod
    def _validate_personal_data_consent(cls, value: bool) -> bool:
        if not value:
            raise invalid_value(
                ErrorCode.PERSONAL_DATA_CONSENT_REQUIRED,
                "Consent to personal data processing is required",
            )
        return value


# Поля, які в оновленні можна пропустити, але не можна передати як null
_NOT_NULL_ON_USER_UPDATE = (
    "first_name",
    "last_name",
    "nickname",
    "phone",
    "birth_date",
    "gender",
    "city_id",
    # Порожній список очищає поле, тож null для нього не потрібен
    "interests",
    "availability",
)


def _hide_null_in_schema(schema: dict[str, Any]) -> None:
    """Прибирає null зі схеми OpenAPI для полів, де null відхиляється.

    Тип X | None потрібен, щоб поле можна було пропустити; SkipJsonSchema[None] тут не
    підходить, бо змінює формат помилок валідації.
    """
    for field in _NOT_NULL_ON_USER_UPDATE:
        variants = schema["properties"][field].pop("anyOf")
        schema["properties"][field].update(*(v for v in variants if v != {"type": "null"}))


class UserUpdate(BaseModel):
    """Часткове оновлення: змінюються лише передані поля."""

    model_config = ConfigDict(extra="forbid", json_schema_extra=_hide_null_in_schema)

    # None тут означає лише «поле не передали»: явний null відхиляє валідатор нижче
    first_name: PersonName | None = None
    last_name: PersonName | None = None
    patronymic: Annotated[PersonName | None, BeforeValidator(_empty_to_none)] = None
    nickname: Annotated[Nickname | None, BeforeValidator(_empty_to_none)] = None
    phone: Phone | None = None
    birth_date: BirthDate | None = None
    gender: GenderEnum | None = None
    city_id: CityId | None = None
    bio: Annotated[Bio | None, BeforeValidator(_empty_to_none)] = None
    interests: Interests | None = None
    availability: Availability | None = None

    @field_validator(*_NOT_NULL_ON_USER_UPDATE)
    @classmethod
    def _not_null(cls, value: object) -> object:
        # Не викликається для пропущених полів, лише для явно переданого null
        if value is None:
            raise invalid_value(ErrorCode.NULL_NOT_ALLOWED, "Field cannot be null")
        return value


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    first_name: str
    last_name: str
    patronymic: str | None
    nickname: str
    phone: str
    birth_date: date
    gender: GenderEnum
    city_id: int
    bio: str | None
    interests: list[ProjectCategoryEnum]
    availability: list[AvailabilityEnum]
    platform_role: RoleEnum
    parental_consent: bool


class CityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    region: str


class HoursBalance(BaseModel):
    """Баланс підтверджених годин волонтера й прогрес рівня досвіду (R-26, R-27)."""

    # Сума підтверджених годин: у JSON рядок із двома знаками після коми, як і всі години
    confirmed_hours: Decimal
    experience_level: ExperienceLevelEnum
    # None на найвищому рівні
    next_level: ExperienceLevelEnum | None
    # Скільки годин бракує до наступного рівня; None на найвищому рівні
    hours_to_next_level: Decimal | None

    @classmethod
    def from_hours(cls, confirmed_hours: Decimal) -> HoursBalance:
        next_level = next_level_info(confirmed_hours)
        # Без записів участі сума — Decimal(0), а в JSON має бути "0.00", як і в решти годин
        confirmed_hours = confirmed_hours.quantize(HOURS_STEP)
        return cls(
            confirmed_hours=confirmed_hours,
            experience_level=level_for_hours(confirmed_hours),
            next_level=next_level[0] if next_level else None,
            hours_to_next_level=next_level[1] if next_level else None,
        )


class UserProfileRead(UserRead, HoursBalance):
    """Профіль користувача разом з містом, балансом годин і рівнем досвіду."""

    city: CityRead | None = None

    @classmethod
    def from_user(cls, user: User, confirmed_hours: Decimal) -> UserProfileRead:
        return cls.model_validate(
            {
                **{name: getattr(user, name) for name in UserRead.model_fields},
                "city": user.city,
                **HoursBalance.from_hours(confirmed_hours).model_dump(),
            }
        )


class VolunteerCardRead(BaseModel):
    """Картка волонтера для організації (R-26): без контактів та інших особистих даних.

    Немає й біографії: це вільний текст, у якому волонтер міг залишити контакти.
    """

    id: int
    first_name: str | None
    last_name: str
    nickname: str | None
    city: CityRead | None
    experience_level: ExperienceLevelEnum
    confirmed_hours: Decimal
    # Інтереси й зручний час (R-03): значення зі сталих наборів, тож контактів у них немає
    interests: list[ProjectCategoryEnum]
    availability: list[AvailabilityEnum]
    # Оцінка й кількість відгуків організацій про волонтера; без відгуків оцінка — None
    average_rating: float | None
    reviews_count: int
