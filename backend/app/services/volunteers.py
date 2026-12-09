"""Обмежена картка волонтера для рішення щодо його заявки чи запрошення (R-26)."""

from collections.abc import Iterable, Sequence
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import errors
from app.models import Attendance, Feedback, FeedbackTargetEnum, User
from app.models.experience import HOURS_STEP, level_for_hours
from app.schemas.users import CityRead, VolunteerCardRead
from app.services.feedbacks import rounded_average
from app.services.project_join_requests import get_confirmed_hours
from app.services.users import get_user_with_details
from app.services.volunteer_visibility import can_view_volunteer


async def _volunteer_ratings(
    db_session: AsyncSession, user_ids: Iterable[int]
) -> dict[int, tuple[float | None, int]]:
    """Оцінка й кількість відгуків організацій про кожного волонтера; без відгуків — немає."""
    ids = set(user_ids)
    if not ids:
        return {}
    rows = await db_session.execute(
        select(Attendance.user_id, func.avg(Feedback.rating), func.count(Feedback.id))
        .select_from(Feedback)
        .join(Feedback.attendance)
        .where(Feedback.target == FeedbackTargetEnum.volunteer, Attendance.user_id.in_(ids))
        .group_by(Attendance.user_id)
    )
    return {user_id: (rounded_average(average), count) for user_id, average, count in rows}


def _card(
    user: User, hours: Decimal, average_rating: float | None, reviews: int
) -> VolunteerCardRead:
    hours = hours.quantize(HOURS_STEP)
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
        reviews_count=reviews,
    )


async def volunteer_cards(
    db_session: AsyncSession, users: Sequence[User]
) -> dict[int, VolunteerCardRead]:
    """Картки кількох волонтерів за id: два запити на всю сторінку, а не на кожного.

    Права не перевіряє: це робить той, хто викликає. Місто користувачів має бути завантажене.
    """
    ids = {user.id for user in users}
    hours = await get_confirmed_hours(db_session, ids)
    ratings = await _volunteer_ratings(db_session, ids)
    return {
        user.id: _card(user, hours[user.id], *ratings.get(user.id, (None, 0))) for user in users
    }


async def get_volunteer_card(
    db_session: AsyncSession, viewer_id: int, volunteer_id: int
) -> VolunteerCardRead:
    # Перевірка прав до пошуку користувача в БД, щоб не перебирати зайняті user_id (NF-03)
    if not await can_view_volunteer(db_session, viewer_id, volunteer_id):
        raise errors.not_volunteer_card_viewer()
    user = await get_user_with_details(db_session, volunteer_id)
    if user is None:
        raise errors.user_not_found()
    return (await volunteer_cards(db_session, [user]))[user.id]
