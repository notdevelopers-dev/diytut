import re
from collections.abc import Callable, Iterable
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)

from app.errors import ErrorCode, invalid_value
from app.models import (
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgAvatarEnum,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
)
from app.schemas.projects import ProjectListItem
from app.schemas.users import MAX_BIGINT, CityId, Phone, _empty_to_none

EDRPOU_LENGTH = 8


def edrpou_check_digit(digits: str) -> int:
    """Контрольна цифра коду ЄДРПОУ за алгоритмом Мінстату."""
    number = int(digits)
    weights = [7, 1, 2, 3, 4, 5, 6] if 30000000 <= number <= 60000000 else [1, 2, 3, 4, 5, 6, 7]
    for shift in (0, 2):
        remainder = sum(int(d) * (w + shift) for d, w in zip(digits[:7], weights, strict=True)) % 11
        if remainder < 10:
            return remainder
    return 0


def _check_edrpou(value: str) -> str:
    if len(value) != EDRPOU_LENGTH or not value.isdigit():
        raise invalid_value(
            ErrorCode.INVALID_EDRPOU,
            "EDRPOU code must consist of {length} digits",
            length=EDRPOU_LENGTH,
        )
    if edrpou_check_digit(value) != int(value[-1]):
        raise invalid_value(
            ErrorCode.INVALID_EDRPOU_CHECKSUM, "EDRPOU code has an invalid check digit"
        )
    return value


OrganizationName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=200)
]
_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")


def _check_email(value: str) -> str:
    """Формат адреси без зовнішніх залежностей. Власна перевірка замість pattern, щоб
    помилка мала свій код (invalid_email), а не загальний string_pattern_mismatch."""
    if not _EMAIL.fullmatch(value):
        raise invalid_value(ErrorCode.INVALID_EMAIL, "Email address is not valid")
    return value


# Адресу зберігаємо в нижньому регістрі
OrganizationEmail = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_lower=True, max_length=254),
    AfterValidator(_check_email),
]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Edrpou = Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(_check_edrpou)]

MAX_URL_LENGTH = 500
MAX_SOCIAL_LINKS = 5


def _check_url(value: str) -> str:
    """Абсолютна адреса http(s) з доменом: її відкриває адміністратор і відвідувачі сторінки."""
    try:
        parts = urlsplit(value)
        host = parts.hostname
    except ValueError as error:
        raise invalid_value(ErrorCode.INVALID_URL, "Invalid URL") from error
    if parts.scheme.lower() not in ("http", "https"):
        raise invalid_value(
            ErrorCode.URL_SCHEME_NOT_ALLOWED, "URL must start with http:// or https://"
        )
    if not host or "." not in host or any(char.isspace() for char in value):
        raise invalid_value(ErrorCode.INVALID_URL, "Invalid URL")
    return value


Url = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=MAX_URL_LENGTH),
    AfterValidator(_check_url),
]


def _unique_links(links: list[str]) -> list[str]:
    """Прибирає повтори, зберігаючи порядок, у якому посилання ввели."""
    return list(dict.fromkeys(links))


SocialLinks = Annotated[
    list[Url], Field(max_length=MAX_SOCIAL_LINKS), AfterValidator(_unique_links)
]


def email_domain_matches_website(email: str, website: str | None) -> bool | None:
    """Чи збігається домен пошти організації з доменом її сайту; None — сайту немає.

    Піддомени з будь-якого боку теж збіг: info@kyiv.example.org і https://example.org.
    """
    if website is None:
        return None
    email_domain = email.rpartition("@")[2].lower().removeprefix("www.")
    host = (urlsplit(website).hostname or "").lower().removeprefix("www.")
    if not email_domain or not host:
        return False
    return (
        email_domain == host
        or email_domain.endswith(f".{host}")
        or host.endswith(f".{email_domain}")
    )


class OrganizationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: OrganizationName
    email: OrganizationEmail
    phone: Phone
    city_id: CityId
    description: Annotated[Description | None, BeforeValidator(_empty_to_none)] = None
    edrpou: Annotated[Edrpou | None, BeforeValidator(_empty_to_none)] = None
    website: Annotated[Url | None, BeforeValidator(_empty_to_none)] = None
    social_links: SocialLinks = []
    # Одна з базових іконок; без вибору — іконка організації з макета
    avatar: OrgAvatarEnum = OrgAvatarEnum.truck


# Поля, які в оновленні можна пропустити, але не можна передати як null
_NOT_NULL_ON_UPDATE = ("name", "email", "phone", "city_id", "social_links", "avatar")

# Поля, які перевіряє адміністратор: змінювати їх можна лише після відхилення (задача 509)
REVIEWED_FIELDS = ("name", "edrpou")


def _hide_null_in_schema(*fields: str) -> Callable[[dict[str, Any]], None]:
    """Прибирає null зі схеми OpenAPI для полів, де null відхиляється.

    Тип X | None потрібен, щоб поле можна було пропустити; SkipJsonSchema[None] тут не
    підходить, бо змінює формат помилок валідації.
    """

    def hide(schema: dict[str, Any]) -> None:
        for field in fields:
            variants = schema["properties"][field].pop("anyOf")
            schema["properties"][field].update(*(v for v in variants if v != {"type": "null"}))

    return hide


def _reject_null(value: object) -> object:
    # Не викликається для пропущених полів, лише для явно переданого null
    if value is None:
        raise invalid_value(ErrorCode.NULL_NOT_ALLOWED, "Field cannot be null")
    return value


class OrganizationUpdate(BaseModel):
    """Часткове оновлення: змінюються лише передані поля.

    Назву й код ЄДРПОУ перевіряє адміністратор, тож змінити їх можна лише у відхиленої
    організації (REVIEWED_FIELDS), перед повторною подачею; це перевіряє сервіс.
    """

    model_config = ConfigDict(
        extra="forbid", json_schema_extra=_hide_null_in_schema(*_NOT_NULL_ON_UPDATE)
    )

    # None тут означає лише «поле не передали»: явний null відхиляє валідатор нижче
    name: OrganizationName | None = None
    email: OrganizationEmail | None = None
    phone: Phone | None = None
    city_id: CityId | None = None
    # null або порожній рядок прибирає опис, код ЄДРПОУ чи сайт
    description: Annotated[Description | None, BeforeValidator(_empty_to_none)] = None
    edrpou: Annotated[Edrpou | None, BeforeValidator(_empty_to_none)] = None
    website: Annotated[Url | None, BeforeValidator(_empty_to_none)] = None
    # Замінює весь список; [] прибирає всі посилання
    social_links: SocialLinks | None = None
    # Аватарку можна змінити в будь-якому статусі: адміністратор її не перевіряє
    avatar: OrgAvatarEnum | None = None

    _not_null = field_validator(*_NOT_NULL_ON_UPDATE)(_reject_null)


class OrganizationDraftCreate(BaseModel):
    """Чернетка заявки на створення організації: обов'язкова лише назва.

    Передані поля перевіряються одразу, так само як у OrganizationCreate (формат пошти,
    телефону, коду ЄДРПОУ, посилань); повноту перевіряє подача. Порожній рядок — те саме,
    що поле не заповнене.
    """

    model_config = ConfigDict(extra="forbid")

    name: OrganizationName
    email: Annotated[OrganizationEmail | None, BeforeValidator(_empty_to_none)] = None
    phone: Annotated[Phone | None, BeforeValidator(_empty_to_none)] = None
    city_id: CityId | None = None
    description: Annotated[Description | None, BeforeValidator(_empty_to_none)] = None
    edrpou: Annotated[Edrpou | None, BeforeValidator(_empty_to_none)] = None
    website: Annotated[Url | None, BeforeValidator(_empty_to_none)] = None
    social_links: SocialLinks = []
    avatar: OrgAvatarEnum = OrgAvatarEnum.truck


# У чернетці null нічого не очищує лише в назви, списку посилань і аватарки (вона завжди є)
_DRAFT_NOT_NULL_ON_UPDATE = ("name", "social_links", "avatar")


class OrganizationDraftUpdate(BaseModel):
    """Часткова зміна чернетки: змінюються лише передані поля, null чи порожній рядок
    очищує поле. Назву не очистити (null — 422), посилання очищує []."""

    model_config = ConfigDict(
        extra="forbid", json_schema_extra=_hide_null_in_schema(*_DRAFT_NOT_NULL_ON_UPDATE)
    )

    name: OrganizationName | None = None
    email: Annotated[OrganizationEmail | None, BeforeValidator(_empty_to_none)] = None
    phone: Annotated[Phone | None, BeforeValidator(_empty_to_none)] = None
    city_id: CityId | None = None
    description: Annotated[Description | None, BeforeValidator(_empty_to_none)] = None
    edrpou: Annotated[Edrpou | None, BeforeValidator(_empty_to_none)] = None
    website: Annotated[Url | None, BeforeValidator(_empty_to_none)] = None
    social_links: SocialLinks | None = None
    avatar: OrgAvatarEnum | None = None

    _not_null = field_validator(*_DRAFT_NOT_NULL_ON_UPDATE)(_reject_null)


class OrganizationDraftRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str | None
    phone: str | None
    city_id: int | None
    description: str | None
    edrpou: str | None
    website: str | None
    social_links: list[str]
    avatar: OrgAvatarEnum
    created_at: datetime
    # Коли чернетку востаннє зберегли: форма показує це в «Етапах перевірки»
    updated_at: datetime


class OrganizationDraftPage(BaseModel):
    items: list[OrganizationDraftRead]
    total: int


class OrganizationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str
    phone: str
    city_id: int
    description: str | None
    edrpou: str | None
    website: str | None
    social_links: list[str]
    avatar: OrgAvatarEnum
    status: OrgStatusEnum
    created_at: datetime


_PERMISSION_ORDER = {permission: index for index, permission in enumerate(OrgPermissionEnum)}


def sorted_permissions(permissions: Iterable[OrgPermissionEnum]) -> list[OrgPermissionEnum]:
    """Права в порядку OrgPermissionEnum: відповідь не залежить від порядку в запиті."""
    return sorted(set(permissions), key=_PERMISSION_ORDER.__getitem__)


class MemberRoleFields(BaseModel):
    """Роль учасника в організації: що показати й що дозволити на фронтенді."""

    # Ключ вбудованої ролі (owner, admin, member); null — власна роль організації. Права
    # перевіряйте за permissions, а не за ключем: права адміністратора можна змінити
    role: OrgMemberRoleEnum | None
    role_id: int
    role_name: str
    permissions: list[OrgPermissionEnum]

    @staticmethod
    def of(role: OrganizationRole) -> dict[str, Any]:
        return {
            "role": role.system_key,
            "role_id": role.id,
            "role_name": role.name,
            "permissions": sorted_permissions(role.effective_permissions),
        }


class OrganizationProfile(OrganizationRead, MemberRoleFields):
    """Профіль організації для її учасника разом із його роллю й правами в ній."""

    # Причина блокування (задача 510); null, якщо організацію не заблоковано. Лише тут і в
    # адмінці: заблокована організація публічно не показується
    blocked_reason: str | None
    # Причина відхилення від адміністратора; лише поки організацію відхилено. Після повторної
    # подачі review_comment лишається для адміністратора, а учасникам уже не показується
    rejection_reason: str | None

    @classmethod
    def from_membership(cls, membership: OrganizationMember) -> OrganizationProfile:
        organization = OrganizationRead.model_validate(membership.organization)
        is_rejected = membership.organization.status == OrgStatusEnum.rejected
        return cls(
            **organization.model_dump(),
            blocked_reason=membership.organization.blocked_reason,
            rejection_reason=membership.organization.review_comment if is_rejected else None,
            **MemberRoleFields.of(membership.role),
        )


class OrganizationMembership(MemberRoleFields):
    """Коротко про організацію користувача: чи показувати фронтенду режим організації."""

    id: int
    name: str
    status: OrgStatusEnum
    # Аватарка в меню й шапці, щоб організації користувача різнилися без окремих запитів
    avatar: OrgAvatarEnum

    @classmethod
    def from_membership(cls, membership: OrganizationMember) -> OrganizationMembership:
        organization = membership.organization
        return cls(
            id=organization.id,
            name=organization.name,
            status=organization.status,
            avatar=organization.avatar,
            **MemberRoleFields.of(membership.role),
        )


RoleName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
Permissions = Annotated[
    list[OrgPermissionEnum],
    Field(max_length=len(OrgPermissionEnum) * 2),
    AfterValidator(sorted_permissions),
]


class OrganizationRoleCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: RoleName
    permissions: Permissions = []


class OrganizationRoleUpdate(BaseModel):
    """Часткове оновлення ролі: змінюються лише передані поля."""

    model_config = ConfigDict(extra="forbid")

    name: RoleName | None = None
    permissions: Permissions | None = None

    @field_validator("name", "permissions")
    @classmethod
    def _not_null(cls, value: object) -> object:
        # Не викликається для пропущених полів, лише для явно переданого null
        if value is None:
            raise invalid_value(ErrorCode.NULL_NOT_ALLOWED, "Field cannot be null")
        return value


class OrganizationRoleRead(BaseModel):
    id: int
    name: str
    # Ключ вбудованої ролі; null — роль, яку створила сама організація
    system_key: OrgMemberRoleEnum | None
    # Для власника — усі права: його роль не змінюється
    permissions: list[OrgPermissionEnum]
    members_count: int

    @classmethod
    def from_role(cls, role: OrganizationRole, members_count: int) -> OrganizationRoleRead:
        return cls(
            id=role.id,
            name=role.name,
            system_key=role.system_key,
            permissions=sorted_permissions(role.effective_permissions),
            members_count=members_count,
        )


class MemberRoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role_id: Annotated[int, Field(gt=0, le=MAX_BIGINT)]


class OwnershipTransfer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Учасник організації, який стане власником
    user_id: Annotated[int, Field(gt=0, le=MAX_BIGINT)]


class OrganizationMemberRead(MemberRoleFields):
    user_id: int
    joined_at: datetime

    @classmethod
    def from_membership(cls, membership: OrganizationMember) -> OrganizationMemberRead:
        return cls(
            user_id=membership.user_id,
            joined_at=membership.joined_at,
            **MemberRoleFields.of(membership.role),
        )


class MemberUser(BaseModel):
    """Хто учасник: без контактів, як і в заявках на вступ."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    first_name: str | None
    last_name: str
    nickname: str | None
    city_id: int | None


class OrganizationMemberListItem(OrganizationMemberRead):
    user: MemberUser

    @classmethod
    def from_membership(cls, membership: OrganizationMember) -> OrganizationMemberListItem:
        return cls(
            **OrganizationMemberRead.from_membership(membership).model_dump(),
            user=MemberUser.model_validate(membership.user),
        )


class OrganizationMemberPage(BaseModel):
    items: list[OrganizationMemberListItem]
    total: int


class OrganizationCardFields(BaseModel):
    """Поля картки каталогу, що беруться з самої організації."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str
    phone: str
    city_id: int
    description: str | None
    status: OrgStatusEnum
    created_at: datetime


class OrganizationReputation(BaseModel):
    """Репутація організації за її проєктами, крім прихованих (задача 512); рахує
    app/services/organization_reputation.py. Значення за замовчуванням — «ще нічого немає»."""

    # Відгуки волонтерів про проєкти; без відгуків average_rating — null, а не 0
    average_rating: float | None = None
    reviews_count: int = 0
    # Підтверджені волонтерські години в її проєктах, зокрема знеособлені після видалення
    # акаунта, і скільки різних волонтерів їх відпрацювали (участь із 0 годин не рахується)
    volunteer_hours: Decimal = Decimal("0.00")
    volunteers_count: int = 0


class OrganizationListItem(OrganizationCardFields, OrganizationReputation):
    # Активних проєктів (опублікованих і ще не завершених), як у каталозі (задача 507)
    projects_count: int

    @classmethod
    def from_organization(
        cls,
        organization: Organization,
        *,
        projects_count: int,
        reputation: OrganizationReputation,
    ) -> OrganizationListItem:
        """Картка каталогу: поля організації й пораховані для всієї сторінки лічильники."""
        fields = OrganizationCardFields.model_validate(organization).model_dump()
        return cls(**fields, **reputation.model_dump(), projects_count=projects_count)


class OrganizationPage(BaseModel):
    items: list[OrganizationListItem]
    # Скільки всього схвалених організацій під фільтром, для пагінації
    total: int


class OrganizationDetailRead(OrganizationRead, OrganizationReputation):
    """Публічна сторінка організації (R-16): профіль і опубліковані проєкти.

    Точні час і місце проєктів — лише для тих, хто має до них доступ (R-22).
    """

    projects: list[ProjectListItem] = []
