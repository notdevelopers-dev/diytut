from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query

from app import errors
from app.auth import CurrentUserId
from app.db import DbSessionDep
from app.schemas.notifications import (
    NotificationAudienceEnum,
    NotificationRead,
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
    """Фільтр за кабінетом: ?audience=personal або ?audience=organization&organization_id=…

    Членство не перевіряється: фільтр лише звужує власні сповіщення користувача.
    """
    if audience is None or audience == NotificationAudienceEnum.personal:
        if organization_id is not None:
            raise errors.notification_organization_not_allowed()
        return None if audience is None else service.Audience()
    if organization_id is None:
        raise errors.notification_organization_required()
    return service.Audience(organization_id)


AudienceDep = Annotated[service.Audience | None, Depends(_audience)]


@router.get("")
async def list_notifications(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    audience: AudienceDep,
    # Лише непрочитані: центр сповіщень показує нове, не завантажуючи весь список
    unread: bool = False,
    limit: Annotated[int, Query(ge=1, le=MAX_NOTIFICATIONS)] = MAX_NOTIFICATIONS,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[NotificationRead]:
    notifications = await service.list_notifications(
        db_session, user_id, audience, unread=unread, limit=limit, offset=offset
    )
    return [NotificationRead.model_validate(n) for n in notifications]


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
