"""Обмежена картка волонтера для рішення щодо його заявки (R-26)."""

from sqlalchemy.ext.asyncio import AsyncSession

from app import errors
from app.models import Attendance, Feedback, FeedbackTargetEnum
from app.models.experience import HOURS_STEP, level_for_hours
from app.schemas.users import CityRead, VolunteerCardRead
from app.services.feedbacks import feedback_summary
from app.services.project_join_requests import get_confirmed_hours
from app.services.users import get_user_with_details
from app.services.volunteer_visibility import can_view_volunteer


async def get_volunteer_card(
    db_session: AsyncSession, viewer_id: int, volunteer_id: int
) -> VolunteerCardRead:
    # Перевірка прав до пошуку користувача в БД, щоб не перебирати зайняті user_id (NF-03)
    if not await can_view_volunteer(db_session, viewer_id, volunteer_id):
        raise errors.not_volunteer_card_viewer()
    user = await get_user_with_details(db_session, volunteer_id)
    # Картки видаленого акаунта немає: у списках лишилося лише знеособлене ім'я
    if user is None or user.deleted_at is not None:
        raise errors.user_not_found()

    hours = (await get_confirmed_hours(db_session, [user.id]))[user.id].quantize(HOURS_STEP)
    average_rating, reviews_count = await feedback_summary(
        db_session,
        Attendance.user_id == user.id,
        Feedback.target == FeedbackTargetEnum.volunteer,
    )
    # Поля перелічені явно: так нове поле моделі User, зокрема контакт, не потрапить у картку
    return VolunteerCardRead(
        id=user.id,
        first_name=user.first_name,
        last_name=user.last_name,
        nickname=user.nickname,
        city=CityRead.model_validate(user.city) if user.city else None,
        experience_level=level_for_hours(hours),
        confirmed_hours=hours,
        average_rating=average_rating,
        reviews_count=reviews_count,
    )
