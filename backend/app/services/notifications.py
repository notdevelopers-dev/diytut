from dataclasses import dataclass

from sqlalchemy import ColumnElement, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import errors
from app.models import Notification
from app.schemas.notifications import OrganizationUnreadCount, UnreadCount


@dataclass(frozen=True)
class Audience:
    """Сповіщення одного кабінету: особисті (organization_id = None) чи однієї організації."""

    organization_id: int | None = None


def _filters(user_id: int, audience: Audience | None) -> list[ColumnElement[bool]]:
    """Сповіщення користувача; з audience — лише цього кабінету, без нього — усі."""
    filters = [Notification.user_id == user_id]
    if audience is None:
        return filters
    column = Notification.audience_organization_id
    filters.append(
        column.is_(None) if audience.organization_id is None else column == audience.organization_id
    )
    return filters


async def list_notifications(
    db_session: AsyncSession,
    user_id: int,
    audience: Audience | None,
    *,
    unread: bool,
    limit: int,
    offset: int,
) -> list[Notification]:
    """Сповіщення користувача, нові спершу; з unread — лише непрочитані."""
    filters = _filters(user_id, audience)
    if unread:
        filters.append(Notification.is_read.is_(False))
    query = (
        select(Notification)
        .where(*filters)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(await db_session.scalars(query))


async def count_unread(db_session: AsyncSession, user_id: int) -> UnreadCount:
    """Непрочитані за кабінетами: усього, особисті й по кожній організації.

    Один запит на всі кабінети: лічильник у шапці й підказка про нове в іншому кабінеті не
    потребують запиту на кожен. Покривається індексом ix_notifications_user_id_is_read.
    """
    rows = await db_session.execute(
        select(Notification.audience_organization_id, func.count())
        .where(Notification.user_id == user_id, Notification.is_read.is_(False))
        .group_by(Notification.audience_organization_id)
        # NULLS FIRST: особисті першими, організації за зростанням id
        .order_by(Notification.audience_organization_id.asc().nulls_first())
    )
    personal = 0
    organizations: list[OrganizationUnreadCount] = []
    for organization_id, count in rows:
        if organization_id is None:
            personal = count
        else:
            organizations.append(
                OrganizationUnreadCount(organization_id=organization_id, count=count)
            )
    total = personal + sum(item.count for item in organizations)
    return UnreadCount(count=total, personal=personal, organizations=organizations)


async def mark_read(db_session: AsyncSession, user_id: int, notification_id: int) -> Notification:
    # Чуже сповіщення для користувача не існує: так не видно, які id зайняті
    notification = await db_session.scalar(
        select(Notification).where(
            Notification.id == notification_id, Notification.user_id == user_id
        )
    )
    if notification is None:
        raise errors.notification_not_found()
    # Повторна позначка нічого не змінює і не є помилкою
    if not notification.is_read:
        notification.is_read = True
        await db_session.commit()
    return notification


async def mark_all_read(db_session: AsyncSession, user_id: int, audience: Audience | None) -> int:
    """Позначає прочитаними всі сповіщення кабінету (без audience — усі) одним UPDATE."""
    result = await db_session.execute(
        update(Notification)
        .where(*_filters(user_id, audience), Notification.is_read.is_(False))
        .values(is_read=True)
    )
    await db_session.commit()
    return result.rowcount
