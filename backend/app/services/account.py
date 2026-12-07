"""Видалення акаунта користувачем (R-05, NF-08)."""

from datetime import UTC, datetime

from sqlalchemy import delete, exists, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.models import (
    GenderEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    LoginEvent,
    Notification,
    NotificationTypeEnum,
    OrganizationIgnoredUser,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    ProjectStatusEnum,
    RoleEnum,
)
from app.services.project_join_requests import ACTIVE_STATUSES, notify_organizers
from app.services.users import get_user_for_update

# Ім'я, яке інші бачать замість імені видаленого користувача там, де він лишився: учасники
# минулих проєктів, години, відгуки. Окремого стану для фронтенду це не потребує
DELETED_USER_LAST_NAME = "Видалений користувач"

# Проєкти, події яких ще попереду: організація має дізнатися, що місце звільнилося
_UPCOMING_STATUSES = (ProjectStatusEnum.published, ProjectStatusEnum.hidden)


def deleted_user_email(user_id: int) -> str:
    """Унікальна заглушка замість пошти: email обов'язковий і унікальний.

    Домен .invalid зарезервовано (RFC 2606), тож листів на нього не надіслати, а справжня
    пошта звільняється для нової реєстрації.
    """
    return f"deleted-{user_id}@deleted.invalid"


async def _is_owner(db_session: AsyncSession, user_id: int) -> bool:
    """Чи власник користувач хоч однієї організації."""
    owner = (
        select(OrganizationMember.user_id)
        .join(OrganizationRole, OrganizationRole.id == OrganizationMember.role_id)
        .where(
            OrganizationMember.user_id == user_id,
            OrganizationRole.system_key == OrgMemberRoleEnum.owner,
        )
    )
    return bool(await db_session.scalar(select(exists(owner))))


async def _cancel_active_requests(db_session: AsyncSession, user_id: int) -> None:
    """Скасовує заявки, за якими ще чекають на волонтера.

    Заявки на розгляді (на проєкти й на вступ) і схвалені на проєкти, що ще не почалися,
    стають `cancelled`; організатори проєктів отримують join_request_cancelled, як і коли
    волонтер скасовує заявку сам. Схвалені заявки на проєкти, що вже почалися, лишаються
    записом про участь.
    """
    now = datetime.now(UTC)
    requests = await db_session.scalars(
        select(JoinRequest)
        .options(joinedload(JoinRequest.project))
        .where(JoinRequest.user_id == user_id, JoinRequest.status.in_(ACTIVE_STATUSES))
        .order_by(JoinRequest.id)
        .with_for_update(of=JoinRequest)
    )
    for join_request in requests:
        project = join_request.project
        upcoming = (
            join_request.target == JoinRequestTargetEnum.project
            and project.status in _UPCOMING_STATUSES
            and project.starts_at > now
        )
        if join_request.status == JoinRequestStatusEnum.accepted and not upcoming:
            continue
        join_request.status = JoinRequestStatusEnum.cancelled
        if upcoming:
            await notify_organizers(
                db_session,
                project,
                join_request,
                NotificationTypeEnum.join_request_cancelled,
                "Заявку скасовано",
                f"Волонтер видалив акаунт, тож його заявку на проєкт «{project.title}» скасовано.",
            )


async def delete_account(db_session: AsyncSession, user_id: int, email: str) -> None:
    """Видаляє акаунт м'яко: ставить deleted_at і стирає персональні дані.

    Рядок користувача лишається, тож години, відгуки, журнали входів і дій адміністратора
    зберігають зв'язок із ним, але показують знеособлене ім'я. Сесії акаунта стають
    недійсними (app.auth), а новий вхід тим самим Google-акаунтом починає реєстрацію наново.
    """
    # Блокування: паралельне оновлення профілю чи друге видалення чекає на це
    user = await get_user_for_update(db_session, user_id)
    if user is None or user.deleted_at is not None:
        raise errors.user_not_found()
    if email.casefold() != user.email.casefold():
        raise errors.account_deletion_not_confirmed()
    # Організація без власника лишилася б без того, хто нею керує; передачі власності ще немає
    if await _is_owner(db_session, user_id):
        raise errors.owner_cannot_delete_account()

    await _cancel_active_requests(db_session, user_id)
    # Вихід з усіх організацій; ролі й рішення, ухвалені від їхнього імені, лишаються
    await db_session.execute(
        delete(OrganizationMember).where(OrganizationMember.user_id == user_id)
    )
    # Особисті дані поза рядком користувача: сповіщення йому й позначки «ігнорувати» про нього
    await db_session.execute(delete(Notification).where(Notification.user_id == user_id))
    await db_session.execute(
        delete(OrganizationIgnoredUser).where(OrganizationIgnoredUser.user_id == user_id)
    )
    # Журнал входів лишається для статистики, але без IP-адрес
    await db_session.execute(
        update(LoginEvent).where(LoginEvent.user_id == user_id).values(ip=None)
    )

    user.deleted_at = datetime.now(UTC)
    # google_sub = NULL: наступний вхід через Google не знайде цей рядок
    user.google_sub = None
    user.email = deleted_user_email(user.id)
    user.first_name = None
    user.last_name = DELETED_USER_LAST_NAME
    user.patronymic = None
    user.nickname = None
    user.phone = None
    user.birth_date = None
    user.gender = GenderEnum.prefer_not_to_say
    user.city_id = None
    user.bio = None
    # Адміністратор платформи після видалення більше не отримує сповіщень адміністраторам
    user.platform_role = RoleEnum.user
    user.parental_consent = False
    await db_session.commit()
