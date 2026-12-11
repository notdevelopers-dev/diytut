import enum
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models import NotificationTypeEnum


class NotificationAudienceEnum(enum.StrEnum):
    """Фільтр сповіщень за кабінетом (параметр audience)."""

    # Особисті: профіль волонтера (audience_organization_id = null)
    personal = enum.auto()
    # Кабінет однієї організації: потрібен і organization_id
    organization = enum.auto()


class NotificationPayloadRead(BaseModel):
    """id пов'язаних об'єктів і причина рішення (задача 507): ключі є завжди, невідомі — null.

    Шлях, куди веде сповіщення, фронтенд будує з type і цих полів (README, «Сповіщення»).
    """

    organization_id: int | None = None
    project_id: int | None = None
    join_request_id: int | None = None
    # Запрошення до організації і той, кому його надіслали (organization_invitation_*)
    invitation_id: int | None = None
    user_id: int | None = None
    # Причина чи коментар адміністратора платформи; у message вона теж є, останнім реченням
    reason: str | None = None


class NotificationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    type: NotificationTypeEnum
    title: str
    message: str
    is_read: bool
    # null — особисте сповіщення (профіль волонтера); id — для кабінету цієї організації
    audience_organization_id: int | None
    payload: NotificationPayloadRead
    created_at: datetime


class NotificationsSort(enum.StrEnum):
    """Порядок сповіщень за часом створення."""

    newest = enum.auto()
    oldest = enum.auto()


class NotificationPage(BaseModel):
    items: list[NotificationRead]
    # Скільки сповіщень під фільтрами й пошуком, для пагінації й лічильника вкладки
    total: int


class OrganizationUnreadCount(BaseModel):
    organization_id: int
    count: int


class UnreadCount(BaseModel):
    # Усі непрочитані сповіщення користувача
    count: int
    # З них особисті (профіль волонтера)
    personal: int
    # З них для кабінетів організацій: лише ті, де є непрочитані, за зростанням id
    organizations: list[OrganizationUnreadCount]


class ReadAllResult(BaseModel):
    # Скільки сповіщень цей запит позначив прочитаними
    updated: int
