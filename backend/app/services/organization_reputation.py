"""Репутація організації для каталогу й публічної сторінки (задача 512): відгуки волонтерів про
її проєкти й підтверджені волонтерські години в них."""

from collections.abc import Iterable

from sqlalchemy import ColumnElement, Numeric, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.models import Attendance, Feedback, FeedbackTargetEnum, Project, ProjectStatusEnum
from app.schemas.organizations import OrganizationReputation
from app.services.feedbacks import feedback_counts, feedback_summary_and_items, rounded_average
from app.services.organizations import get_approved_organization

RATINGS = range(1, 6)


def counts_for_reputation() -> ColumnElement[bool]:
    """Проєкти, з яких складається репутація організації: усі, крім прихованих — прихований
    адміністратором проєкт публічно не існує, тож його відгуки й години не рахуються й не
    показуються. Запит має приєднати Project."""
    return Project.status != ProjectStatusEnum.hidden


async def organization_reputation(
    db_session: AsyncSession, organization_ids: Iterable[int]
) -> dict[int, OrganizationReputation]:
    """Репутація кожної з організацій двома запитами на всю сторінку списку; для кожного id
    є запис, зокрема порожній (без відгуків і годин)."""
    ids = list(organization_ids)
    result = {organization_id: OrganizationReputation() for organization_id in ids}
    if not ids:
        return result

    ratings = await db_session.execute(
        select(Project.organization_id, func.avg(Feedback.rating), func.count(Feedback.id))
        .select_from(Feedback)
        .join(Feedback.attendance)
        .join(Attendance.project)
        .where(
            Project.organization_id.in_(ids),
            counts_for_reputation(),
            feedback_counts(),
            Feedback.target == FeedbackTargetEnum.project,
        )
        .group_by(Project.organization_id)
    )
    for organization_id, average, count in ratings:
        result[organization_id].average_rating = rounded_average(average)
        result[organization_id].reviews_count = count

    # Участь із 0 годин — волонтер не прийшов: ні годин, ні участі. Знеособлені записи
    # (акаунт видалено) дають години, але не волонтера: count(DISTINCT) пропускає NULL
    participation = await db_session.execute(
        select(
            Project.organization_id,
            cast(func.sum(Attendance.hours), Numeric(12, 2)),
            func.count(Attendance.user_id.distinct()),
        )
        .select_from(Attendance)
        .join(Attendance.project)
        .where(Project.organization_id.in_(ids), counts_for_reputation(), Attendance.hours > 0)
        .group_by(Project.organization_id)
    )
    for organization_id, hours, volunteers in participation:
        result[organization_id].volunteer_hours = hours
        result[organization_id].volunteers_count = volunteers
    return result


async def list_organization_feedbacks(
    db_session: AsyncSession, organization_id: int, *, limit: int, offset: int
) -> tuple[float | None, int, dict[int, int], list[Feedback]]:
    """Публічні відгуки волонтерів про проєкти схваленої організації, свіжіші першими, разом
    із розподілом оцінок (скільки відгуків з кожною оцінкою від 1 до 5).

    Несхвалена організація публічно не існує: 404, як і для її сторінки (R-07).
    """
    await get_approved_organization(db_session, organization_id)
    filters = (
        Attendance.project_id.in_(
            select(Project.id).where(
                Project.organization_id == organization_id, counts_for_reputation()
            )
        ),
        Feedback.target == FeedbackTargetEnum.project,
    )
    average, total, items = await feedback_summary_and_items(
        db_session,
        *filters,
        load_options=(
            joinedload(Feedback.author),
            joinedload(Feedback.attendance, innerjoin=True).joinedload(
                Attendance.project, innerjoin=True
            ),
        ),
        limit=limit,
        offset=offset,
    )
    distribution = dict.fromkeys(RATINGS, 0)
    if total:
        rows = await db_session.execute(
            select(Feedback.rating, func.count())
            .select_from(Feedback)
            .join(Feedback.attendance)
            .where(feedback_counts(), *filters)
            .group_by(Feedback.rating)
        )
        distribution.update({rating: count for rating, count in rows})
    return average, total, distribution, items
