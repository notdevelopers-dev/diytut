import enum
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    computed_field,
    model_validator,
)

from app.errors import ErrorCode, invalid_value
from app.models import (
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    ProjectStatusEnum,
)
from app.models.experience import ExperienceLevelEnum, level_for_hours
from app.schemas.feedbacks import FeedbackOrganizationBrief
from app.schemas.projects import CURRENT_STATUS, EventDetails
from app.schemas.users import MAX_BIGINT, _empty_to_none

JoinRequestMessage = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]


class JoinRequestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Необов'язковий супровідний лист; порожній рядок зберігаємо як NULL
    message: Annotated[JoinRequestMessage | None, BeforeValidator(_empty_to_none)] = None


class JoinRequestReview(BaseModel):
    """Рішення організації щодо заявки; повернути заявку на розгляд не можна."""

    model_config = ConfigDict(extra="forbid")

    status: Literal[JoinRequestStatusEnum.accepted, JoinRequestStatusEnum.rejected]
    # Разом із відхиленням заявки на проєкт: волонтер більше не зможе подавати заявки
    # на проєкти цієї організації, доки вона не зніме ігнор
    ignore: bool = False
    # Разом із прийняттям заявки на вступ: роль нового учасника (задача 505). Без неї —
    # базова роль «Учасник»
    role_id: Annotated[int | None, Field(gt=0, le=MAX_BIGINT)] = None

    @model_validator(mode="after")
    def ignore_only_with_rejection(self) -> JoinRequestReview:
        if self.ignore and self.status != JoinRequestStatusEnum.rejected:
            raise invalid_value(
                ErrorCode.IGNORE_REQUIRES_REJECTION,
                "A volunteer can be ignored only together with a rejection",
            )
        if self.role_id is not None and self.status != JoinRequestStatusEnum.accepted:
            raise invalid_value(
                ErrorCode.ROLE_REQUIRES_ACCEPTANCE,
                "A role can be chosen only together with an acceptance",
            )
        return self


class JoinRequestApplicant(BaseModel):
    """Хто подав заявку: мінімум даних, потрібний організації для рішення."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    first_name: str | None
    last_name: str
    nickname: str | None
    city_id: int | None


class JoinRequestRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    target: JoinRequestTargetEnum
    organization_id: int
    # Заповнений лише для заявки на проєкт
    project_id: int | None
    message: str | None
    status: JoinRequestStatusEnum
    reviewed_at: datetime | None
    created_at: datetime


class JoinRequestReviewer(BaseModel):
    """Хто з учасників організації розглянув заявку."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    first_name: str | None
    last_name: str


class JoinRequestProjectBrief(BaseModel):
    """Проєкт заявки в кабінеті організації: назва для рядка й посилання на його заявки."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str


class OrganizationJoinRequestRead(JoinRequestRead):
    """Заявка в кабінеті організації разом із даними волонтера."""

    user: JoinRequestApplicant
    # Лише для заявки на проєкт
    project: JoinRequestProjectBrief | None
    # Лише для розглянутої заявки
    reviewer: JoinRequestReviewer | None


class OrganizationJoinRequestsFilter(enum.StrEnum):
    """Які заявки (на вступ і на проєкти) показати в кабінеті організації."""

    pending = enum.auto()
    # Розглянуті: схвалені й відхилені
    processed = enum.auto()
    all = enum.auto()


class JoinRequestsSort(enum.StrEnum):
    """Порядок заявок: розглянутих — за датою рішення, решти — за датою подачі."""

    newest = enum.auto()
    oldest = enum.auto()


class JoinRequestCounts(BaseModel):
    """Лічильники вкладок кабінету: без урахування пошуку."""

    pending: int
    processed: int


class OrganizationJoinRequestPage(BaseModel):
    items: list[OrganizationJoinRequestRead]
    # Скільки заявок під фільтром і пошуком, для пагінації
    total: int
    counts: JoinRequestCounts


class JoinRequestReviewRead(JoinRequestRead):
    """Результат розгляду для організації: хто з її адміністраторів ухвалив рішення."""

    reviewed_by: int | None


class ProjectJoinRequestStatusRead(JoinRequestRead):
    """Стан кнопки «Приєднатись» на картці проєкту."""

    # Лише для відхиленої заявки: коли закінчиться пауза й можна подати нову. None —
    # повторна заявка неможлива (проєкт уже почався чи закритий) або не потрібна
    can_reapply_at: datetime | None
    # Чи можна скасувати заявку зараз і, для схваленої, до якого часу (за годину до початку)
    can_cancel: bool
    cancel_deadline: datetime | None

    @classmethod
    def from_status(
        cls,
        join_request: JoinRequest,
        can_reapply_at: datetime | None,
        cancel: tuple[bool, datetime | None],
    ) -> ProjectJoinRequestStatusRead:
        can_cancel, cancel_deadline = cancel
        return cls(
            **JoinRequestRead.model_validate(join_request).model_dump(),
            can_reapply_at=can_reapply_at,
            can_cancel=can_cancel,
            cancel_deadline=cancel_deadline,
        )


class ProjectJoinRequestApplicant(JoinRequestApplicant):
    """Волонтер у заявці на проєкт: організація бачить його рівень і години (R-27)."""

    confirmed_hours: Decimal

    @computed_field
    @property
    def experience_level(self) -> ExperienceLevelEnum:
        return level_for_hours(self.confirmed_hours)


class ProjectJoinRequestCounts(BaseModel):
    """Скільки заявок на проєкт у кожному статусі: лічильники вкладок, без урахування пошуку."""

    pending: int
    accepted: int
    rejected: int
    cancelled: int


class ProjectJoinRequestRead(JoinRequestRead):
    """Заявка на проєкт у кабінеті організації разом із даними й рівнем волонтера."""

    user: ProjectJoinRequestApplicant

    @classmethod
    def from_request(
        cls, join_request: JoinRequest, confirmed_hours: Decimal
    ) -> ProjectJoinRequestRead:
        applicant = JoinRequestApplicant.model_validate(join_request.user)
        return cls(
            **JoinRequestRead.model_validate(join_request).model_dump(),
            user=ProjectJoinRequestApplicant(
                **applicant.model_dump(), confirmed_hours=confirmed_hours
            ),
        )


class ProjectJoinRequestPage(BaseModel):
    items: list[ProjectJoinRequestRead]
    # Скільки заявок під статусом і пошуком, для пагінації
    total: int
    counts: ProjectJoinRequestCounts


class JoinRequestProject(EventDetails):
    """Коротко про проєкт у списку власних заявок волонтера.

    Точний час — лише після схвалення заявки (R-22), до того тільки дні події.
    """

    id: int
    organization_id: int
    title: str
    status: ProjectStatusEnum = Field(validation_alias=CURRENT_STATUS)
    is_online: bool
    city_id: int | None


class ProjectParticipantRead(BaseModel):
    """Учасник проєкту: волонтер зі схваленою заявкою, без контактів."""

    user: ProjectJoinRequestApplicant
    accepted_at: datetime | None

    @classmethod
    def from_request(
        cls, join_request: JoinRequest, confirmed_hours: Decimal
    ) -> ProjectParticipantRead:
        request = ProjectJoinRequestRead.from_request(join_request, confirmed_hours)
        return cls(user=request.user, accepted_at=request.reviewed_at)


class ProjectParticipantPage(BaseModel):
    items: list[ProjectParticipantRead]
    # Скільки всього учасників, для пагінації
    total: int


class MyProjectJoinRequestRead(JoinRequestRead):
    project: JoinRequestProject
    # Як у ProjectJoinRequestStatusRead: для кнопки «Скасувати» на сторінці «Мої заявки»
    can_cancel: bool
    cancel_deadline: datetime | None

    @classmethod
    def from_request(
        cls,
        join_request: JoinRequest,
        cancel: tuple[bool, datetime | None],
        *,
        show_details: bool,
    ) -> MyProjectJoinRequestRead:
        can_cancel, cancel_deadline = cancel
        return cls(
            **JoinRequestRead.model_validate(join_request).model_dump(),
            # Точний час і місце — лише для доступних проєктів (R-22)
            project=JoinRequestProject.for_viewer(join_request.project, show_details=show_details),
            can_cancel=can_cancel,
            cancel_deadline=cancel_deadline,
        )


class MyProjectsFilter(enum.StrEnum):
    """Які проєкти волонтера показати."""

    # Заявку схвалено, подія ще не завершилася
    upcoming = enum.auto()
    # Подія завершилася, і волонтер не позначений відсутнім
    completed = enum.auto()


class MyProject(JoinRequestProject):
    organization: FeedbackOrganizationBrief


class MyProjectRead(BaseModel):
    """Проєкт, у якому волонтер бере чи брав участь (R-26)."""

    model_config = ConfigDict(from_attributes=True)

    project: MyProject
    # None, доки організатор не підтвердив участь
    hours: Decimal | None
    # Підтверджена участь: за нею волонтер залишає відгук про проєкт; None, як і hours
    attendance_id: int | None
    # Чи залишив волонтер відгук про проєкт за цю участь: фронтенд ховає кнопку відгуку
    has_project_feedback: bool


class IgnoredUserRead(BaseModel):
    """Волонтер у списку ігнору організації."""

    model_config = ConfigDict(from_attributes=True)

    user: JoinRequestApplicant
    ignored_by: int | None
    created_at: datetime


class IgnoredUserPage(BaseModel):
    items: list[IgnoredUserRead]
    # Скільки волонтерів в ігнорі під пошуком, для пагінації й лічильника вкладки
    total: int
