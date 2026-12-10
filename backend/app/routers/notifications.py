from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query

from app import errors
from app.auth import CurrentUserId
from app.db import DbSessionDep, SearchQuery
from app.schemas.notifications import (
    NotificationAudienceEnum,
    NotificationPage,
    NotificationRead,
    NotificationsSort,
    ReadAllResult,
    UnreadCount,
)
from app.schemas.users import MAX_BIGINT, MAX_INT32
from app.services import notifications as service

# Більше за раз центру сповіщень у шапці не потрібно
MAX_NOTIFICATIONS = 50

router = APIRouter()


def _audience(
    # Без audience — сповіщення всіх кабінетів
    audience: NotificationAudienceEnum | None = None,
    organization_id: Annotated[int | None, Query(gt=0, le=MAX_BIGINT)] = None,
) -> service.Audience | None:
    """Фільтр за кабінетом: ?audience=personal або ?audience=organization[&organization_id=…]

    audience=organization без organization_id — кабінети всіх організацій користувача.
    Членство в названій організації не перевіряється: фільтр лише звужує власні сповіщення.
    """
    if organization_id is not None and audience != NotificationAudienceEnum.organization:
        raise errors.notification_organization_not_allowed()
    return None if audience is None else service.Audience(audience, organization_id)


AudienceDep = Annotated[service.Audience | None, Depends(_audience)]


@router.get("", deprecated=True)
async def list_notifications(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    audience: AudienceDep,
    # Лише непрочитані: центр сповіщень показує нове, не завантажуючи весь список
    unread: bool = False,
    limit: Annotated[int, Query(ge=1, le=MAX_NOTIFICATIONS)] = MAX_NOTIFICATIONS,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[NotificationRead]:
    """Застарілий: масив без total. Лишається для вкладок, відкритих зі старим фронтендом
    до деплою; фронтенд тепер читає /notifications/page."""
    notifications = await service.list_notifications(
        db_session, user_id, audience, unread=unread, limit=limit, offset=offset
    )
    return [NotificationRead.model_validate(n) for n in notifications]


@router.get("/page")
async def list_notifications_page(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    audience: AudienceDep,
    unread: bool = False,
    # Пошук у заголовку й тексті сповіщення
    search: SearchQuery = None,
    sort: NotificationsSort = NotificationsSort.newest,
    limit: Annotated[int, Query(ge=1, le=MAX_NOTIFICATIONS)] = MAX_NOTIFICATIONS,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> NotificationPage:
    notifications, total = await service.list_notifications_page(
        db_session,
        user_id,
        audience,
        unread=unread,
        limit=limit,
        offset=offset,
        search=search,
        sort=sort,
    )
    return NotificationPage(
        items=[NotificationRead.model_validate(n) for n in notifications], total=total
    )


@router.get("/unread-count")
async def read_unread_count(db_session: DbSessionDep, user_id: CurrentUserId) -> UnreadCount:
    return await service.count_unread(db_session, user_id)


@router.post("/read-all")
async def mark_all_notifications_read(
    db_session: DbSessionDep, user_id: CurrentUserId, audience: AudienceDep
) -> ReadAllResult:
    return ReadAllResult(updated=await service.mark_all_read(db_session, user_id, audience))


@router.patch("/{notification_id}/read")
async def mark_notification_read(
    notification_id: Annotated[int, Path(gt=0, le=MAX_BIGINT)],
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> NotificationRead:
    notification = await service.mark_read(db_session, user_id, notification_id)
    return NotificationRead.model_validate(notification)
