"""Відгуки після підтвердженої участі з ненульовими годинами (R-28)."""

from collections.abc import Iterable
from typing import Any, NamedTuple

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
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from app.schemas.feedbacks import FeedbackCreate
from app.services.organizations import (
    get_approved_organization,
    get_user_membership,
    role_grants_any,
)
from app.services.project_join_requests import ensure_not_hidden, lock_project
from app.services.projects import get_visible_project

# Ім'я задане явно в моделі: конвенція дала б оманливе uq_feedbacks_attendance_id
UNIQUE_FEEDBACK_CONSTRAINT = "uq_feedbacks_attendance_id_target"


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
        if attendance.user_id is None:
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
    if data.target == FeedbackTargetEnum.volunteer and attendance.user_id is None:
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


def _rounded(average: Any) -> float | None:
    """Середня оцінка з двома знаками після коми; без відгуків — None, а не 0."""
    return round(float(average), 2) if average is not None else None


async def _feedback_summary_and_items(
    db_session: AsyncSession,
    *filters: ColumnElement[bool],
    load_options: tuple[Any, ...],
    limit: int,
    offset: int,
) -> tuple[float | None, int, list[Feedback]]:
    """Спільний підрахунок середньої оцінки, загальної кількості й сторінки відгуків."""
    total, avg_rating = (
        await db_session.execute(
            select(func.count(Feedback.id), func.avg(Feedback.rating))
            .select_from(Feedback)
            .join(Feedback.attendance)
            .where(*filters)
        )
    ).one()
    average = _rounded(avg_rating)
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
    return await _feedback_summary_and_items(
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
    """Відгуки організацій про волонтера (для самого волонтера та схвалених організаторів)."""
    # Перевірка прав до пошуку користувача в БД, щоб не перебирати зайняті user_id (NF-03)
    if caller_id != target_user_id:
        can_view = await db_session.scalar(
            select(OrganizationMember.organization_id)
            .join(OrganizationMember.organization)
            .join(OrganizationRole, OrganizationRole.id == OrganizationMember.role_id)
            .where(
                OrganizationMember.user_id == caller_id,
                Organization.status == OrgStatusEnum.approved,
                role_grants_any(OrgPermissionEnum.review_requests, OrgPermissionEnum.leave_reviews),
            )
            .limit(1)
        )
        if can_view is None:
            raise errors.not_volunteer_feedback_viewer()

    if await db_session.scalar(select(User.id).where(User.id == target_user_id)) is None:
        raise errors.user_not_found()

    return await _feedback_summary_and_items(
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


# --- Рейтинг організації (задача 512) ---


def _rated_project() -> ColumnElement[bool]:
    """Чиї відгуки складають рейтинг організації: усіх її проєктів, крім прихованих —
    прихований адміністратором проєкт публічно не існує, тож і його відгуки не рахуються й не
    показуються. Запит має приєднати Project."""
    return Project.status != ProjectStatusEnum.hidden


class OrganizationRating(NamedTuple):
    average_rating: float | None
    reviews_count: int


NO_RATING = OrganizationRating(None, 0)


async def organization_ratings(
    db_session: AsyncSession, organization_ids: Iterable[int]
) -> dict[int, OrganizationRating]:
    """Середня оцінка й кількість відгуків волонтерів про проєкти кожної з організацій, одним
    запитом на всю сторінку списку; організацій без відгуків у словнику немає (NO_RATING)."""
    ids = list(organization_ids)
    if not ids:
        return {}
    rows = await db_session.execute(
        select(Project.organization_id, func.avg(Feedback.rating), func.count(Feedback.id))
        .select_from(Feedback)
        .join(Feedback.attendance)
        .join(Attendance.project)
        .where(
            Project.organization_id.in_(ids),
            _rated_project(),
            Feedback.target == FeedbackTargetEnum.project,
        )
        .group_by(Project.organization_id)
    )
    return {
        organization_id: OrganizationRating(_rounded(average), count)
        for organization_id, average, count in rows
    }


async def list_organization_feedbacks(
    db_session: AsyncSession, organization_id: int, *, limit: int, offset: int
) -> tuple[float | None, int, list[Feedback]]:
    """Публічні відгуки волонтерів про проєкти схваленої організації, свіжіші першими.

    Несхвалена організація публічно не існує: 404, як і для її сторінки (R-07).
    """
    await get_approved_organization(db_session, organization_id)
    return await _feedback_summary_and_items(
        db_session,
        Attendance.project_id.in_(
            select(Project.id).where(Project.organization_id == organization_id, _rated_project())
        ),
        Feedback.target == FeedbackTargetEnum.project,
        load_options=(
            joinedload(Feedback.author),
            joinedload(Feedback.attendance, innerjoin=True).joinedload(
                Attendance.project, innerjoin=True
            ),
        ),
        limit=limit,
        offset=offset,
    )
