"""Підбір свайпами й запрошення на проєкти (app/models/matching.py)."""

from datetime import datetime
from typing import Annotated, Self

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

from app.models import InvitationStatusEnum, JoinRequest, Project, ProjectInvitation
from app.schemas.feedbacks import FeedbackOrganizationBrief
from app.schemas.join_requests import JoinRequestMessage, JoinRequestRead
from app.schemas.projects import SHOW_DETAILS, EventDetails, ProjectListItem
from app.schemas.users import MAX_BIGINT, VolunteerCardRead, _empty_to_none


class MatchProjectRead(ProjectListItem):
    """Картка проєкту для волонтера в стрічці й запрошеннях: поля каталогу, організація й
    зайняті місця (вільних — capacity - accepted_count). Організація вбудована, щоб картці
    не був потрібен окремий запит."""

    organization: FeedbackOrganizationBrief
    accepted_count: int

    @classmethod
    def from_project(cls, project: Project, accepted_count: int, *, show_details: bool) -> Self:
        """Проєкт має бути завантажений разом з організацією."""
        # Усі поля моделі беремо з проєкту, а не з model_dump() каталожної схеми: той пропускає
        # cover_key (exclude=True), з якого обчислюється cover_url
        skipped = cls.DERIVED_FIELDS | {"accepted_count", "organization"}
        fields = {name: getattr(project, name) for name in cls.model_fields if name not in skipped}
        fields["status"] = project.current_status
        # Причину приховування бачать лише учасники організації й адміністратор платформи
        fields["hidden_reason"] = None
        return cls.model_validate(
            fields | {"accepted_count": accepted_count, "organization": project.organization},
            context={SHOW_DETAILS: show_details},
        )


class MatchFeedPage(BaseModel):
    items: list[MatchProjectRead]
    # Скільки ще проєктів у стрічці волонтера, разом із тими, що в items
    total: int


class ApplicantProjectBrief(EventDetails):
    """Проєкт заявки в колоді організації: її учасники бачать точний час (R-22)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    is_online: bool
    city_id: int | None
    capacity: int
    # Скільки місць уже зайнято схваленими заявками
    accepted_count: int


class ApplicantDeckItem(BaseModel):
    """Заявка в колоді організації: сама заявка, картка волонтера й проєкт."""

    join_request: JoinRequestRead
    volunteer: VolunteerCardRead
    # null — заявка на вступ до організації
    project: ApplicantProjectBrief | None

    @classmethod
    def from_request(
        cls, join_request: JoinRequest, volunteer: VolunteerCardRead, accepted_count: int | None
    ) -> Self:
        project = None
        if join_request.project is not None:
            project = ApplicantProjectBrief.model_validate(
                {
                    **{
                        name: getattr(join_request.project, name)
                        for name in ApplicantProjectBrief.model_fields
                        if name not in ApplicantProjectBrief.DERIVED_FIELDS | {"accepted_count"}
                    },
                    "accepted_count": accepted_count or 0,
                },
                context={SHOW_DETAILS: True},
            )
        return cls(
            join_request=JoinRequestRead.model_validate(join_request),
            volunteer=volunteer,
            project=project,
        )


class ApplicantDeckPage(BaseModel):
    items: list[ApplicantDeckItem]
    # Скільки всього заявок у колоді під фільтром, без урахування курсору after_id
    total: int


class VolunteerDeckPage(BaseModel):
    items: list[VolunteerCardRead]
    # Скільки ще волонтерів у стрічці для цього проєкту, разом із тими, що в items
    total: int


class InvitationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: Annotated[int, Field(gt=0, le=MAX_BIGINT)]
    # Необов'язковий лист волонтеру; порожній рядок зберігаємо як NULL
    message: Annotated[JoinRequestMessage | None, BeforeValidator(_empty_to_none)] = None


class InvitationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    organization_id: int
    user_id: int
    message: str | None
    status: InvitationStatusEnum
    responded_at: datetime | None
    created_at: datetime


class SentInvitationRead(InvitationRead):
    """Запрошення в списку проєкту для організації, з карткою волонтера."""

    volunteer: VolunteerCardRead

    @classmethod
    def from_invitation(cls, invitation: ProjectInvitation, volunteer: VolunteerCardRead) -> Self:
        return cls(**InvitationRead.model_validate(invitation).model_dump(), volunteer=volunteer)


class SentInvitationPage(BaseModel):
    items: list[SentInvitationRead]
    total: int


class MyInvitationRead(InvitationRead):
    """Запрошення для волонтера: проєкт з організацією й чи можна ще відповісти."""

    project: MatchProjectRead
    # Запрошення чекає на відповідь, а проєкт ще приймає учасників: опублікований, не
    # почався, організація схвалена
    can_respond: bool

    @classmethod
    def from_invitation(
        cls,
        invitation: ProjectInvitation,
        accepted_count: int,
        *,
        show_details: bool,
        can_respond: bool,
    ) -> Self:
        return cls(
            **InvitationRead.model_validate(invitation).model_dump(),
            project=MatchProjectRead.from_project(
                invitation.project, accepted_count, show_details=show_details
            ),
            can_respond=can_respond,
        )


class MyInvitationPage(BaseModel):
    items: list[MyInvitationRead]
    total: int


class InvitationAcceptRead(InvitationRead):
    """Прийняте запрошення разом зі схваленою заявкою на проєкт, яку воно створило."""

    join_request: JoinRequestRead

    @classmethod
    def from_result(cls, invitation: ProjectInvitation, join_request: JoinRequest) -> Self:
        return cls(
            **InvitationRead.model_validate(invitation).model_dump(),
            join_request=JoinRequestRead.model_validate(join_request),
        )
