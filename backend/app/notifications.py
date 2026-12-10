from collections.abc import Iterable
from typing import TypedDict

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, NotificationTypeEnum

# Куди веде клік по сповіщенню, фронтенд визначає з type і payload (задача 507): у payload —
# id пов'язаних об'єктів, тож збережені сповіщення не застаріють після зміни маршрутів, а
# бекенд не мусить знати шляхів фронтенду. Склад payload для кожного типу й кому адресоване
# сповіщення — у README, розділ «Сповіщення».


class NotificationPayload(TypedDict, total=False):
    """id пов'язаних об'єктів і причина рішення; ключі зі значенням None не зберігаються."""

    organization_id: int | None
    project_id: int | None
    join_request_id: int | None
    invitation_id: int | None
    # Хто прийняв чи відхилив запрошення до організації
    user_id: int | None
    # Причина чи коментар адміністратора платформи або причина скасування проєкту організацією;
    # у message вона теж є, останнім реченням
    reason: str | None


# Ті самі значення показує кабінет (frontend/src/features/organizations/utils.ts); CI
# звіряє їх (npm run check:support-constants)
# Куди писати з питаннями щодо перевірки організації; показується у сповіщенні про відмову
SUPPORT_EMAIL = "diytut-support@googlegroups.com"
# Скільки триває розгляд заявки, зокрема повторної
REVIEW_TERM = "до 3 робочих днів"


def create_notification(
    db_session: AsyncSession,
    user_id: int,
    type_: NotificationTypeEnum,
    title: str,
    message: str,
    payload: NotificationPayload | None = None,
    *,
    audience_organization_id: int | None = None,
) -> Notification:
    """Додає сповіщення до сесії, але не зберігає його.

    Зберігає той, хто викликав, своїм commit: так сповіщення з'являється лише разом із
    подією, про яку воно повідомляє, а за відкату не лишається сповіщення про те,
    чого не сталося.

    audience_organization_id — id організації, якщо сповіщення адресоване user_id як її
    учаснику і має показуватися в кабінеті цієї організації; None — особисте сповіщення
    (профіль волонтера).
    """
    stored = {key: value for key, value in (payload or {}).items() if value is not None}
    notification = Notification(
        user_id=user_id,
        type=type_,
        title=title,
        message=message,
        payload=stored,
        audience_organization_id=audience_organization_id,
    )
    db_session.add(notification)
    return notification


def create_notifications(
    db_session: AsyncSession,
    user_ids: Iterable[int],
    type_: NotificationTypeEnum,
    title: str,
    message: str,
    payload: NotificationPayload | None = None,
    *,
    audience_organization_id: int | None = None,
) -> None:
    """Те саме сповіщення кільком адресатам; як і create_notification, лише додає в сесію."""
    for user_id in user_ids:
        create_notification(
            db_session,
            user_id,
            type_,
            title,
            message,
            payload,
            audience_organization_id=audience_organization_id,
        )


async def delete_organization_notifications(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> None:
    """Прибирає сповіщення кабінету організації в того, хто вже не її учасник.

    Кабінету йому більше не відкрити, тож ці сповіщення ніде б не показалися, а непрочитані
    так і висіли б у лічильнику. Як і create_notification, зберігає commit того, хто викликав.
    """
    await db_session.execute(
        delete(Notification).where(
            Notification.user_id == user_id,
            Notification.audience_organization_id == organization_id,
        )
    )
