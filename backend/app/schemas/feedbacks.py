from datetime import datetime
from typing import Annotated, Any

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from app.models import Feedback, FeedbackTargetEnum, User
from app.schemas.users import _empty_to_none

FeedbackComment = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]


class FeedbackCreate(BaseModel):
    """Відгук після підтвердженої участі з ненульовими годинами (R-28)."""

    model_config = ConfigDict(extra="forbid")

    target: FeedbackTargetEnum
    rating: Annotated[int, Field(ge=1, le=5)]
    comment: Annotated[FeedbackComment | None, BeforeValidator(_empty_to_none)] = None


class FeedbackRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    attendance_id: int
    target: FeedbackTargetEnum
    author_id: int | None
    rating: int
    comment: str | None
    created_at: datetime


class FeedbackAuthorBrief(BaseModel):
    """Автор відгуку про проєкт: лише ім'я з ініціалом прізвища (задача 512, NF-04).

    Список публічний, а серед авторів є неповнолітні, тож без id, нікнейма й контактів.
    """

    name: str

    @model_validator(mode="before")
    @classmethod
    def _from_user(cls, value: Any) -> Any:
        if not isinstance(value, User):
            return value
        initial = f"{value.last_name[:1]}." if value.last_name else ""
        name = " ".join(part for part in (value.first_name, initial) if part)
        return {"name": name or "Волонтер"}


class FeedbackProjectBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str


class FeedbackOrganizationBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class ProjectFeedbackItem(BaseModel):
    """Відгук волонтера про проєкт."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    attendance_id: int
    rating: int
    comment: str | None
    created_at: datetime
    # None, якщо волонтер видалив акаунт: оцінка лишається в статистиці проєкту
    author: FeedbackAuthorBrief | None


class ProjectFeedbackPage(BaseModel):
    average_rating: float | None
    total: int
    items: list[ProjectFeedbackItem]


class VolunteerFeedbackItem(BaseModel):
    """Відгук організації про волонтера."""

    id: int
    attendance_id: int
    rating: int
    comment: str | None
    created_at: datetime
    project: FeedbackProjectBrief
    organization: FeedbackOrganizationBrief

    @classmethod
    def from_feedback(cls, feedback: Feedback) -> VolunteerFeedbackItem:
        project = feedback.attendance.project
        return cls(
            id=feedback.id,
            attendance_id=feedback.attendance_id,
            rating=feedback.rating,
            comment=feedback.comment,
            created_at=feedback.created_at,
            project=FeedbackProjectBrief.model_validate(project),
            organization=FeedbackOrganizationBrief.model_validate(project.organization),
        )


class VolunteerFeedbackPage(BaseModel):
    average_rating: float | None
    total: int
    items: list[VolunteerFeedbackItem]


class OrganizationFeedbackItem(ProjectFeedbackItem):
    """Відгук волонтера на сторінці організації: з проєктом, про який він (задача 512)."""

    project: FeedbackProjectBrief

    @classmethod
    def from_feedback(cls, feedback: Feedback) -> OrganizationFeedbackItem:
        item = ProjectFeedbackItem.model_validate(feedback)
        project = FeedbackProjectBrief.model_validate(feedback.attendance.project)
        return cls(**item.model_dump(), project=project)


class OrganizationFeedbackPage(BaseModel):
    average_rating: float | None
    total: int
    # Скільки відгуків з кожною оцінкою (ключі "1"…"5" є завжди): для гістограми зірок
    rating_distribution: dict[int, int]
    items: list[OrganizationFeedbackItem]
