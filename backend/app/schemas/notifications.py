from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models import NotificationTypeEnum


class NotificationPayloadRead(BaseModel):
    """id пов'язаних об'єктів і причина рішення (задача 507): ключі є завжди, невідомі — null.

    Шлях, куди веде сповіщення, фронтенд будує з type і цих полів (README, «Сповіщення»).
    """

    organization_id: int | None = None
    project_id: int | None = None
    join_request_id: int | None = None
    # Причина чи коментар адміністратора платформи; у message вона теж є, останнім реченням
    reason: str | None = None


class NotificationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    type: NotificationTypeEnum
    title: str
    message: str
    is_read: bool
    payload: NotificationPayloadRead
    # Готовий шлях для фронтенду, що ще не будує його з payload; буде прибрано
    link: str | None
    created_at: datetime


class UnreadCount(BaseModel):
    count: int


class ReadAllResult(BaseModel):
    # Скільки сповіщень цей запит позначив прочитаними
    updated: int
