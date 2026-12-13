from datetime import date, datetime
from ipaddress import IPv4Address, IPv6Address
from typing import Annotated, Literal, Self

from pydantic import (
    AliasChoices,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    computed_field,
    model_validator,
)

from app.errors import ErrorCode, invalid_value
from app.models import AdminActionEnum, LoginMethodEnum, OrgStatusEnum, RoleEnum
from app.schemas.organizations import OrganizationRead, email_domain_matches_website
from app.schemas.projects import ProjectListItem
from app.schemas.users import CityRead, _empty_to_none

ReviewComment = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]


class UserBrief(BaseModel):
    """Хто подав заявку: щоб адміністратор міг зв'язатися з ним."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    first_name: str | None
    last_name: str
    nickname: str | None
    phone: str


class OrganizationRequest(OrganizationRead):
    """Заявка на створення організації в тому вигляді, у якому її бачить адміністратор.

    Після повторної подачі (задача 509) reviewed_* описують попереднє рішення: так видно,
    що заявку вже відхиляли й чому.
    """

    city: CityRead
    creator: UserBrief
    reviewed_by: int | None
    reviewed_at: datetime | None
    review_comment: str | None
    # Причина блокування (задача 510); null, якщо організацію не заблоковано
    blocked_reason: str | None
    # Коли організацію востаннє подали на перевірку (після повторної подачі — її час)
    submitted_at: datetime
    updated_at: datetime

    @computed_field
    @property
    def email_domain_matches_website(self) -> bool | None:
        """Підказка для перевірки: домен пошти організації збігається з її сайтом; None — сайту
        немає. Безкоштовні поштові скриньки (gmail.com тощо) з сайтом не збігаються."""
        return email_domain_matches_website(self.email, self.website)


class OrganizationRequestPage(BaseModel):
    items: list[OrganizationRequest]
    # Скільки всього заявок під фільтром, для пагінації
    total: int


class OrganizationReview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal[OrgStatusEnum.approved, OrgStatusEnum.rejected]
    # Обов'язковий при відхиленні: організація має знати, що виправити
    comment: Annotated[ReviewComment | None, BeforeValidator(_empty_to_none)] = None

    @model_validator(mode="after")
    def _comment_required_on_reject(self) -> Self:
        if self.decision == OrgStatusEnum.rejected and self.comment is None:
            raise invalid_value(
                ErrorCode.COMMENT_REQUIRED, "Comment is required when rejecting a request"
            )
        return self


# Причина блокування, приховування чи видалення: її отримує організація у сповіщенні
ModerationReason = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
]


class ModerationRequest(BaseModel):
    """Блокування організації, приховування чи видалення проєкту: причина обов'язкова."""

    model_config = ConfigDict(extra="forbid")

    reason: ModerationReason


class ModerationRevert(BaseModel):
    """Розблокування організації чи повернення проєкту: коментар необов'язковий."""

    model_config = ConfigDict(extra="forbid")

    reason: Annotated[ReviewComment | None, BeforeValidator(_empty_to_none)] = None


class ProjectOrganization(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    status: OrgStatusEnum


class AdminProjectListItem(ProjectListItem):
    """Проєкт у списку адмін-панелі: з усіма деталями й організацією."""

    organization: ProjectOrganization
    updated_at: datetime
    # Чи можна приховати проєкт (Project.is_hideable). Окремим полем, бо status — це
    # current_status: опублікований проєкт після кінця події приходить як completed, а
    # приховати його можна
    can_hide: bool = Field(validation_alias=AliasChoices("is_hideable", "can_hide"))


class AdminProjectPage(BaseModel):
    items: list[AdminProjectListItem]
    total: int


class AdminBrief(BaseModel):
    """Хто з адміністраторів виконав дію; None, якщо його акаунт уже видалено."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    first_name: str | None
    last_name: str


class AdminActionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    action: AdminActionEnum
    admin: AdminBrief | None
    organization_id: int | None
    # Проєкт міг бути вже видалений: тоді id лишається, а назва — в object_name
    project_id: int | None
    # Назва організації чи проєкту на момент дії
    object_name: str
    reason: str | None
    created_at: datetime


class AdminActionPage(BaseModel):
    items: list[AdminActionRead]
    total: int


class DailyLogins(BaseModel):
    date: date
    logins: int
    unique_users: int


class HourlyLogins(BaseModel):
    # Година доби за STATS_TIMEZONE: 0 — з 00:00 до 01:00
    hour: int
    logins: int
    unique_users: int


class LoginStats(BaseModel):
    date_from: date
    date_to: date
    timezone: str
    total_logins: int
    unique_users: int
    # Кожен день періоду, зокрема дні без входів
    days: list[DailyLogins]
    # Лише для періоду з одного дня: усі 24 години, зокрема без входів; інакше null
    hours: list[HourlyLogins] | None


class LoginUser(BaseModel):
    """Хто увійшов: щоб адміністратор бачив, чий це вхід і яка в нього роль на платформі."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    first_name: str | None
    last_name: str
    platform_role: RoleEnum


class LoginEventRead(BaseModel):
    """Один успішний вхід. Невдалі спроби не записуються, тож статусу немає."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    method: LoginMethodEnum
    # Порожній у записах до появи цього поля
    ip: IPv4Address | IPv6Address | None
    # None, якщо акаунт уже видалено
    user: LoginUser | None


class LoginEventPage(BaseModel):
    items: list[LoginEventRead]
    total: int
