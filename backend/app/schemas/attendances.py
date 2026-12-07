from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.errors import ErrorCode, invalid_value
from app.models import Attendance, JoinRequest
from app.schemas.join_requests import JoinRequestApplicant
from app.schemas.projects import MAX_VOLUNTEER_HOURS, VOLUNTEER_HOURS_DECIMAL_PLACES
from app.schemas.users import MAX_BIGINT, HoursBalance

# Більше не потрібно: список учасників теж віддається сторінками до 100, а довгий пакет
# лише тримав би блокування проєкту
MAX_ATTENDANCE_BATCH = 100

# Межі numeric(5, 2), як і в годин проєкту. На відміну від них, 0 дозволено: так позначають,
# що волонтер не прийшов. Верхньої межі за плановими годинами проєкту немає: організатор
# може нарахувати більше, ніж планувалося (наприклад, подія затяглася)
AttendanceHours = Annotated[
    Decimal,
    Field(ge=0, le=MAX_VOLUNTEER_HOURS, decimal_places=VOLUNTEER_HOURS_DECIMAL_PLACES),
]


class AttendanceEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: Annotated[int, Field(gt=0, le=MAX_BIGINT)]
    # Без годин нараховуються години проєкту (volunteer_hours); 0 — волонтер не прийшов
    hours: AttendanceHours | None = None


class AttendanceBatchCreate(BaseModel):
    """Підтвердження участі кількох волонтерів одним запитом: усе або нічого."""

    model_config = ConfigDict(extra="forbid")

    entries: Annotated[list[AttendanceEntry], Field(min_length=1, max_length=MAX_ATTENDANCE_BATCH)]

    @model_validator(mode="after")
    def unique_users(self) -> AttendanceBatchCreate:
        user_ids = [entry.user_id for entry in self.entries]
        if len(user_ids) != len(set(user_ids)):
            raise invalid_value(
                ErrorCode.DUPLICATE_USERS, "Each user can appear in the batch only once"
            )
        return self


class AttendanceUpdate(BaseModel):
    """Виправлення годин наявного запису; змінюється лише кількість годин."""

    model_config = ConfigDict(extra="forbid")

    hours: AttendanceHours


class AttendanceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    # NULL лише в знеособленого запису видаленого акаунта, а такі тут не повертаються
    user_id: int | None
    hours: Decimal
    confirmed_by: int | None
    confirmed_at: datetime
    updated_at: datetime


class MyAttendanceProject(BaseModel):
    """Проєкт із історії участі волонтера: достатньо, щоб показати назву й відкрити сторінку."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    organization_id: int
    title: str


class MyAttendanceRead(BaseModel):
    """Рядок історії участі волонтера: скільки годин і за який проєкт йому нараховано."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    hours: Decimal
    confirmed_at: datetime
    updated_at: datetime
    project: MyAttendanceProject
    # Чи залишив волонтер відгук про проєкт за цю участь: фронтенд ховає кнопку відгуку,
    # а не дізнається про відгук із відмови 409
    has_project_feedback: bool

    @classmethod
    def from_row(cls, attendance: Attendance, has_project_feedback: bool) -> MyAttendanceRead:
        return cls(
            id=attendance.id,
            hours=attendance.hours,
            confirmed_at=attendance.confirmed_at,
            updated_at=attendance.updated_at,
            project=MyAttendanceProject.model_validate(attendance.project),
            has_project_feedback=has_project_feedback,
        )


class MyHoursRead(HoursBalance):
    """Баланс годин волонтера й сторінка історії участі, найновіші записи першими (R-26)."""

    # Усього записів в історії: для пагінації
    total: int
    items: list[MyAttendanceRead]


class ProjectParticipantAttendanceRead(BaseModel):
    """Схвалений учасник проєкту й стан підтвердження його участі."""

    user: JoinRequestApplicant
    # None — участь ще не підтверджено
    attendance: AttendanceRead | None
    # Чи залишила організація відгук про волонтера за цю участь; false і без підтвердження
    has_volunteer_feedback: bool

    @classmethod
    def from_rows(
        cls, join_request: JoinRequest, attendance: Attendance | None, has_volunteer_feedback: bool
    ) -> ProjectParticipantAttendanceRead:
        return cls(
            user=JoinRequestApplicant.model_validate(join_request.user),
            attendance=None if attendance is None else AttendanceRead.model_validate(attendance),
            has_volunteer_feedback=has_volunteer_feedback,
        )
