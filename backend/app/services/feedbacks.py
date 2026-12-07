"""Відгуки після підтвердженої участі з ненульовими годинами (R-28)."""

from typing import Any

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.db import violated_constraint
from app.models import (
    Attendance,
    Feedback,
    FeedbackTargetEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    User,
)
from app.schemas.feedbacks import FeedbackCreate
from app.services.organizations import get_user_membership
from app.services.project_join_requests import ensure_not_hidden, lock_project
from app.services.projects import get_visible_project
from app.services.volunteer_visibility import can_view_volunteer

# Ім'я задане явно в моделі: конвенція дала б оманливе uq_feedbacks_attendance_id
UNIQUE_FEEDBACK_CONSTRAINT = "uq_feedbacks_attendance_id_target"


async def _volunteer_deleted(db_session: AsyncSession, attendance: Attendance) -> bool:
    """Чи видалив волонтер цієї участі акаунт: відгук про нього вже нікому не потрібен."""
    if attendance.user_id is None:
        return True
    deleted_at = await db_session.scalar(
        select(User.deleted_at).where(User.id == attendance.user_id)
    )
    return deleted_at is not None


async def create_feedback(
    db_session: AsyncSession, user_id: int, attendance_id: int, data: FeedbackCreate
) -> Feedback:
    """Створює відгук за підтвердженою участю (лише за hours > 0, по одному від сторони)."""
    # Токен сесії переживає видалення акаунта: без перевірки впали б з 500 на ключі author_id
    if await db_session.get(User, user_id) is None:
        raise errors.not_authenticated()

    attendance = await db_session.scalar(
        select(Attendance)
        .options(joinedload(Attendance.project, innerjoin=True))
        .where(Attendance.id == attendance_id)
    )
    if attendance is None:
        raise errors.attendance_not_found()

    # Членство й організація блокуються до Attendance: такий самий порядок, як в update_attendance
    membership = await get_user_membership(
        db_session,
        user_id,
        attendance.project.organization_id,
        lock=(data.target == FeedbackTargetEnum.volunteer),
    )
    # Сторонній користувач (ні учасник цієї участі, ні учасник організації) бачить 404 (NF-03)
    if attendance.user_id != user_id and membership is None:
        raise errors.attendance_not_found()

    if data.target == FeedbackTargetEnum.project:
        if attendance.user_id != user_id:
            raise errors.not_project_feedback_author()
    else:
        # Учасник організації з правом leave_reviews міг сам брати участь у її проєкті
        if attendance.user_id == user_id:
            raise errors.feedback_about_self()
        if membership is None or not membership.role.grants(OrgPermissionEnum.leave_reviews):
            raise errors.not_volunteer_feedback_author()
        if membership.organization.status == OrgStatusEnum.blocked:
            raise errors.organization_blocked()
        if await _volunteer_deleted(db_session, attendance):
            raise errors.attendance_volunteer_deleted()
        # Прихований адміністратором проєкт заморожено для організації (задача 510). Проєкт
        # блокується між організацією й участю — у тому ж порядку, що й у lock_managed_project
        # та update_attendance. Відгук волонтера про прихований проєкт лишається можливим
        project = await lock_project(db_session, attendance.project_id)
        if project is None:
            raise errors.attendance_not_found()
        ensure_not_hidden(project)

    # Блокування участі: паралельне виправлення годин і повторний POST виконуються по черзі
    attendance = await db_session.scalar(
        select(Attendance)
        .where(Attendance.id == attendance_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if attendance is None:
        raise errors.attendance_not_found()
    if data.target == FeedbackTargetEnum.project and attendance.user_id != user_id:
        raise errors.not_project_feedback_author()
    if data.target == FeedbackTargetEnum.volunteer and await _volunteer_deleted(
        db_session, attendance
    ):
        raise errors.attendance_volunteer_deleted()
    if attendance.hours <= 0:
        raise errors.feedback_requires_hours()

    existing = await db_session.scalar(
        select(Feedback.id).where(
            Feedback.attendance_id == attendance.id,
            Feedback.target == data.target,
        )
    )
    if existing is not None:
        raise errors.feedback_already_exists()

    feedback = Feedback(
        attendance_id=attendance.id,
        target=data.target,
        author_id=user_id,
        rating=data.rating,
        comment=data.comment,
    )
    db_session.add(feedback)
    try:
        await db_session.commit()
    except IntegrityError as error:
        await db_session.rollback()
        if violated_constraint(error) == UNIQUE_FEEDBACK_CONSTRAINT:
            raise errors.feedback_already_exists() from error
        raise

    await db_session.refresh(feedback)
    return feedback


def rounded_average(average: Any) -> float | None:
    """Середня оцінка з двома знаками після коми; без відгуків — None, а не 0."""
    return round(float(average), 2) if average is not None else None


async def feedback_summary(
    db_session: AsyncSession, *filters: ColumnElement[bool]
) -> tuple[float | None, int]:
    """Середня оцінка й кількість відгуків, що відповідають фільтрам."""
    total, avg_rating = (
        await db_session.execute(
            select(func.count(Feedback.id), func.avg(Feedback.rating))
            .select_from(Feedback)
            .join(Feedback.attendance)
            .where(*filters)
        )
    ).one()
    return rounded_average(avg_rating), total


async def feedback_summary_and_items(
    db_session: AsyncSession,
    *filters: ColumnElement[bool],
    load_options: tuple[Any, ...],
    limit: int,
    offset: int,
) -> tuple[float | None, int, list[Feedback]]:
    """Спільний підрахунок середньої оцінки, загальної кількості й сторінки відгуків."""
    average, total = await feedback_summary(db_session, *filters)
    if total == 0 or offset >= total:
        return average, total, []

    items = list(
        await db_session.scalars(
            select(Feedback)
            .join(Feedback.attendance)
            .options(*load_options)
            .where(*filters)
            .order_by(Feedback.created_at.desc(), Feedback.id.desc())
            .limit(limit)
            .offset(offset)
        )
    )
    return average, total, items


async def list_project_feedbacks(
    db_session: AsyncSession,
    project_id: int,
    viewer_id: int | None,
    *,
    limit: int,
    offset: int,
) -> tuple[float | None, int, list[Feedback]]:
    """Відгуки волонтерів про проєкт із середньою оцінкою та пагінацією."""
    await get_visible_project(db_session, project_id, viewer_id)
    return await feedback_summary_and_items(
        db_session,
        Attendance.project_id == project_id,
        Feedback.target == FeedbackTargetEnum.project,
        load_options=(joinedload(Feedback.author),),
        limit=limit,
        offset=offset,
    )


async def list_volunteer_feedbacks(
    db_session: AsyncSession,
    caller_id: int,
    target_user_id: int,
    *,
    limit: int,
    offset: int,
) -> tuple[float | None, int, list[Feedback]]:
    """Відгуки організацій про волонтера: бачать ті самі, що й його картку."""
    # Перевірка прав до пошуку користувача в БД, щоб не перебирати зайняті user_id (NF-03)
    if not await can_view_volunteer(db_session, caller_id, target_user_id):
        raise errors.not_volunteer_feedback_viewer()

    target = select(User.id).where(User.id == target_user_id, User.deleted_at.is_(None))
    if await db_session.scalar(target) is None:
        raise errors.user_not_found()

    return await feedback_summary_and_items(
        db_session,
        Attendance.user_id == target_user_id,
        Feedback.target == FeedbackTargetEnum.volunteer,
        load_options=(
            joinedload(Feedback.attendance, innerjoin=True)
            .joinedload(Attendance.project, innerjoin=True)
            .joinedload(Project.organization, innerjoin=True),
        ),
        limit=limit,
        offset=offset,
    )
