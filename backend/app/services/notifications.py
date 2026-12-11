from dataclasses import dataclass

from sqlalchemy import ColumnElement, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import errors
from app.db import search_filter
from app.models import Notification, OrganizationMember
from app.schemas.notifications import (
    NotificationAudienceEnum,
    NotificationsSort,
    OrganizationUnreadCount,
    UnreadCount,
)


@dataclass(frozen=True)
class Audience:
    """Фільтр за кабінетом: особисті чи кабінети організацій.

    Для кабінетів organization_id — одна організація, None — усі організації користувача.
    """

    kind: NotificationAudienceEnum
    organization_id: int | None = None


def _filters(user_id: int, audience: Audience | None) -> list[ColumnElement[bool]]:
    """Сповіщення користувача; з audience — лише цього кабінету, без нього — усі.

    Сповіщення кабінету — лише організацій, де користувач учасник зараз. Під час виходу з
    організації їх видаляють, але сповіщення, створене паралельно з виходом, могло
    з'явитися вже після: без цієї умови воно висіло б у лічильнику, а відкрити його ніде.
    """
    column = Notification.audience_organization_id
    member_cabinets = column.in_(
        select(OrganizationMember.organization_id).where(OrganizationMember.user_id == user_id)
    )
    filters = [Notification.user_id == user_id]
    if audience is None:
        filters.append(or_(column.is_(None), member_cabinets))
    elif audience.kind == NotificationAudienceEnum.personal:
        filters.append(column.is_(None))
    else:
        filters.append(member_cabinets)
        if audience.organization_id is not None:
            filters.append(column == audience.organization_id)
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
    """Сповіщення користувача, свіжіші спершу; з unread — лише непрочитані."""
    filters = _list_filters(user_id, audience, unread=unread, search=None)
    return await _notifications(
        db_session, filters, NotificationsSort.newest, limit=limit, offset=offset
    )


async def list_notifications_page(
    db_session: AsyncSession,
    user_id: int,
    audience: Audience | None,
    *,
    unread: bool,
    search: str | None,
    sort: NotificationsSort,
    limit: int,
    offset: int,
) -> tuple[list[Notification], int]:
    """Сторінка сповіщень і скільки їх усього під фільтрами; з unread — лише непрочитані,
    з search — лише ті, де запит є в заголовку чи тексті."""
    filters = _list_filters(user_id, audience, unread=unread, search=search)
    total = await db_session.scalar(select(func.count()).select_from(Notification).where(*filters))
    items = await _notifications(db_session, filters, sort, limit=limit, offset=offset)
    return items, total or 0


def _list_filters(
    user_id: int, audience: Audience | None, *, unread: bool, search: str | None
) -> list[ColumnElement[bool]]:
    filters = _filters(user_id, audience)
    if unread:
        filters.append(Notification.is_read.is_(False))
    matches = search_filter(search, Notification.title, Notification.message)
    if matches is not None:
        filters.append(matches)
    return filters


async def _notifications(
    db_session: AsyncSession,
    filters: list[ColumnElement[bool]],
    sort: NotificationsSort,
    *,
    limit: int,
    offset: int,
) -> list[Notification]:
    order = (
        (Notification.created_at.desc(), Notification.id.desc())
        if sort == NotificationsSort.newest
        else (Notification.created_at, Notification.id)
    )
    query = select(Notification).where(*filters).order_by(*order).limit(limit).offset(offset)
    return list(await db_session.scalars(query))


async def count_unread(db_session: AsyncSession, user_id: int) -> UnreadCount:
    """Непрочитані за кабінетами: усього, особисті й по кожній організації.

    Один запит на всі кабінети: лічильник у шапці й підказка про нове в іншому кабінеті не
    потребують запиту на кожен. Покривається індексом ix_notifications_user_unread_audience.
    """
    rows = await db_session.execute(
        select(Notification.audience_organization_id, func.count())
        .where(*_filters(user_id, None), Notification.is_read.is_(False))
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
