"""Запрошення до організації: учасник із правом manage_members запрошує зареєстрованого
користувача за поштою чи нікнеймом, а той приймає чи відхиляє запрошення.

Без згоди нікого до організації не додаємо: запрошення лише пропонує вступ. Прийняте
запрошення дає те саме членство, що й прийнята заявка на вступ.
"""

from datetime import UTC, datetime

from sqlalchemy import Select, delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.db import violated_constraint
from app.models import (
    InvitationStatusEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationInvitation,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
    User,
)
from app.notifications import create_notification, delete_organization_notifications
from app.schemas.organization_invitations import InvitationAnswer, InvitationCreate
from app.services.organization_roles import check_within_actor, get_assignable_role
from app.services.organizations import (
    ensure_organization_limit,
    get_system_role,
    get_user_membership,
    lock_user,
    require_permission,
)

PENDING_INVITATION_INDEX = "uq_organization_invitations_pending_organization_user"
# Обмеження, яке порушує вставка учасника, що вже належить до цієї організації
MEMBERSHIP_PRIMARY_KEY = "pk_organization_members"


def _pending() -> Select[tuple[OrganizationInvitation]]:
    return select(OrganizationInvitation).where(
        OrganizationInvitation.status == InvitationStatusEnum.pending
    )


async def _find_invitee(db_session: AsyncSession, login: str) -> User:
    """Користувач за поштою чи нікнеймом (з @ на початку чи без); обидва — без регістру.

    Пошта й нікнейм зберігаються в нижньому регістрі, тож порівнюємо з ними напряму: так
    працюють унікальні індекси, а не перебір усіх користувачів.
    """
    if "@" in login.removeprefix("@"):
        condition = User.email == login.lower()
    else:
        condition = User.nickname == login.removeprefix("@").lower()
    user = await db_session.scalar(select(User).where(condition))
    if user is None:
        raise errors.invitee_not_found()
    return user


async def _has_pending_join_request(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> bool:
    found = await db_session.scalar(
        select(JoinRequest.id).where(
            JoinRequest.target == JoinRequestTargetEnum.organization,
            JoinRequest.user_id == user_id,
            JoinRequest.organization_id == organization_id,
            JoinRequest.status == JoinRequestStatusEnum.pending,
        )
    )
    return found is not None


async def has_pending_invitation(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> bool:
    found = await db_session.scalar(
        _pending()
        .with_only_columns(OrganizationInvitation.id)
        .where(
            OrganizationInvitation.user_id == user_id,
            OrganizationInvitation.organization_id == organization_id,
        )
    )
    return found is not None


async def create_invitation(
    db_session: AsyncSession, user_id: int, organization_id: int, data: InvitationCreate
) -> OrganizationInvitation:
    actor = await require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.manage_members,
        errors.not_member_manager,
        lock=True,
    )
    organization = actor.organization
    # Заблоковану відсікає require_permission; несхвалена для волонтерів не існує
    if organization.status != OrgStatusEnum.approved:
        raise errors.invitations_require_approval()

    invitee = await _find_invitee(db_session, data.login)
    if await get_user_membership(db_session, invitee.id, organization_id) is not None:
        raise errors.invitee_already_member()
    if await _has_pending_join_request(db_session, invitee.id, organization_id):
        raise errors.invitee_has_join_request()
    if await has_pending_invitation(db_session, invitee.id, organization_id):
        raise errors.invitation_already_pending()

    # Без role_id — базова роль «Учасник», як і в прийнятій заявці. Іншу роль може обрати
    # лише той, хто призначає ролі, за тими самими правилами (не вище за власні права)
    role_id = None
    if data.role_id is not None:
        member_role = await get_system_role(db_session, organization_id, OrgMemberRoleEnum.member)
        if data.role_id != member_role.id:
            if not actor.role.grants(OrgPermissionEnum.assign_roles):
                raise errors.not_role_manager()
            role = await get_assignable_role(db_session, actor, organization_id, data.role_id)
            role_id = role.id

    invitation = OrganizationInvitation(
        organization_id=organization_id,
        user_id=invitee.id,
        role_id=role_id,
        invited_by=user_id,
    )
    db_session.add(invitation)
    try:
        # id потрібен сповіщенню, а порушення обмеження має вилетіти тут, у try
        await db_session.flush()
        create_notification(
            db_session,
            invitee.id,
            NotificationTypeEnum.organization_invitation_received,
            "Запрошення до організації",
            f"Організація «{organization.name}» запрошує вас приєднатися до її команди.",
            payload={"organization_id": organization_id, "invitation_id": invitation.id},
        )
        await db_session.commit()
    except IntegrityError as error:
        # Паралельний запит встиг запросити цього користувача
        await db_session.rollback()
        if violated_constraint(error) == PENDING_INVITATION_INDEX:
            raise errors.invitation_already_pending() from error
        raise

    return await _load(db_session, invitation.id)


async def _load(db_session: AsyncSession, invitation_id: int) -> OrganizationInvitation:
    invitation = await db_session.scalar(
        select(OrganizationInvitation)
        .options(
            joinedload(OrganizationInvitation.user, innerjoin=True),
            joinedload(OrganizationInvitation.organization, innerjoin=True),
            joinedload(OrganizationInvitation.role),
        )
        .where(OrganizationInvitation.id == invitation_id)
        .execution_options(populate_existing=True)
    )
    if invitation is None:
        raise errors.invitation_not_found()
    return invitation


async def list_organization_invitations(
    db_session: AsyncSession, user_id: int, organization_id: int, *, limit: int, offset: int
) -> tuple[list[OrganizationInvitation], int]:
    """Запрошення організації, на які ще не відповіли, від давніших; для manage_members."""
    await require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.manage_members,
        errors.not_member_manager,
    )
    query = _pending().where(OrganizationInvitation.organization_id == organization_id)
    total = await db_session.scalar(select(func.count()).select_from(query.subquery()))
    invitations = await db_session.scalars(
        query.options(
            joinedload(OrganizationInvitation.user, innerjoin=True),
            joinedload(OrganizationInvitation.organization, innerjoin=True),
            joinedload(OrganizationInvitation.role),
        )
        .order_by(OrganizationInvitation.created_at, OrganizationInvitation.id)
        .limit(limit)
        .offset(offset)
    )
    return list(invitations), total or 0


async def _lock_invitation(
    db_session: AsyncSession, invitation_id: int
) -> OrganizationInvitation | None:
    # Відповідь і відкликання одного запрошення виконуються по черзі: друга дія побачить,
    # що на запрошення вже відповіли
    return await db_session.scalar(
        select(OrganizationInvitation)
        .where(OrganizationInvitation.id == invitation_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def _delete_received_notification(
    db_session: AsyncSession, invitation: OrganizationInvitation
) -> None:
    # Запрошення вже не прийняти: сповіщення про нього вело б у нікуди
    await db_session.execute(
        delete(Notification).where(
            Notification.user_id == invitation.user_id,
            Notification.type == NotificationTypeEnum.organization_invitation_received,
            Notification.payload["invitation_id"].as_integer() == invitation.id,
        )
    )


async def revoke_invitation(
    db_session: AsyncSession, user_id: int, organization_id: int, invitation_id: int
) -> None:
    """Відкликає запрошення, на яке ще не відповіли; запрошений лишається без сповіщення."""
    actor = await require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.manage_members,
        errors.not_member_manager,
        lock=True,
    )
    invitation = await _lock_invitation(db_session, invitation_id)
    # Запрошення іншої організації для цього учасника не існує
    if invitation is None or invitation.organization_id != organization_id:
        raise errors.invitation_not_found()
    if invitation.status != InvitationStatusEnum.pending:
        raise errors.invitation_already_answered()
    if invitation.role_id is not None:
        # Як і з видаленням учасника: запрошення з роллю, що має права, яких немає в того,
        # хто відкликає, відкликати не можна. Роль не зміниться: організацію заблоковано
        role = await db_session.get(OrganizationRole, invitation.role_id)
        if role is not None:
            check_within_actor(actor, role)
    invitation.status = InvitationStatusEnum.revoked
    invitation.responded_at = datetime.now(UTC)
    await _delete_received_notification(db_session, invitation)
    await db_session.commit()


async def list_my_invitations(
    db_session: AsyncSession,
    user_id: int,
    *,
    organization_id: int | None,
    limit: int,
    offset: int,
) -> tuple[list[OrganizationInvitation], int]:
    """Запрошення користувача, на які він ще не відповів, від нових.

    Запрошення заблокованої організації не показуються: прийняти їх не можна.
    """
    query = (
        _pending()
        .join(OrganizationInvitation.organization)
        .where(
            OrganizationInvitation.user_id == user_id,
            Organization.status == OrgStatusEnum.approved,
        )
    )
    if organization_id is not None:
        query = query.where(OrganizationInvitation.organization_id == organization_id)
    total = await db_session.scalar(select(func.count()).select_from(query.subquery()))
    invitations = await db_session.scalars(
        query.options(
            joinedload(OrganizationInvitation.user, innerjoin=True),
            joinedload(OrganizationInvitation.organization, innerjoin=True),
            joinedload(OrganizationInvitation.role),
        )
        .order_by(OrganizationInvitation.created_at.desc(), OrganizationInvitation.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(invitations), total or 0


async def _notify_inviter(
    db_session: AsyncSession, invitation: OrganizationInvitation, invitee: User, name: str
) -> None:
    inviter_id = invitation.invited_by
    # Хто запросив, міг уже вийти з організації: кабінету він тоді не відкриє
    if inviter_id is None or inviter_id == invitation.user_id:
        return
    if await get_user_membership(db_session, inviter_id, invitation.organization_id) is None:
        return
    accepted = invitation.status == InvitationStatusEnum.accepted
    who = " ".join(part for part in (invitee.first_name, invitee.last_name) if part)
    if accepted:
        type_ = NotificationTypeEnum.organization_invitation_accepted
        title = "Запрошення прийнято"
        message = f"{who} приєднується до організації «{name}»."
    else:
        type_ = NotificationTypeEnum.organization_invitation_declined
        title = "Запрошення відхилено"
        message = f"{who} відхиляє запрошення до організації «{name}»."
    create_notification(
        db_session,
        inviter_id,
        type_,
        title,
        message,
        payload={
            "organization_id": invitation.organization_id,
            "invitation_id": invitation.id,
            "user_id": invitation.user_id,
        },
        audience_organization_id=invitation.organization_id,
    )


async def _granted_role(
    db_session: AsyncSession, invitation: OrganizationInvitation
) -> OrganizationRole | None:
    """Роль із запрошення, якщо той, хто запросив, і зараз може її дати; інакше None.

    Права перевіряються ще раз, бо запрошення чекає скільки завгодно: того, хто запросив,
    тим часом могли видалити з організації чи позбавити права призначати ролі, і давати роль
    від його імені вже не можна. Організацію заблоковано, тож ні його роль, ні членство до
    кінця транзакції не зміняться.
    """
    if invitation.role_id is None or invitation.invited_by is None:
        return None
    inviter = await get_user_membership(
        db_session, invitation.invited_by, invitation.organization_id
    )
    if inviter is None or not inviter.role.grants(OrgPermissionEnum.assign_roles):
        return None
    # Блокування: роль не видалять і не змінять, доки членство не збережено
    role = await db_session.scalar(
        select(OrganizationRole)
        .where(OrganizationRole.id == invitation.role_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    # Ті самі правила, що й під час запрошення: не роль власника й не вище за власні права
    if (
        role is None
        or role.is_owner
        or not role.effective_permissions <= inviter.role.effective_permissions
    ):
        return None
    return role


async def _cancel_pending_join_request(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> None:
    """Скасовує заявку на вступ, подану паралельно з запрошенням: вступ уже відбувся.

    Заявка стає cancelled, як і заявки скасованого проєкту, а сповіщення про неї тим, хто
    розглядає заявки, видаляються: розглядати вже нічого. Зберігає commit того, хто викликав.
    """
    cancelled = await db_session.scalars(
        update(JoinRequest)
        .where(
            JoinRequest.target == JoinRequestTargetEnum.organization,
            JoinRequest.user_id == user_id,
            JoinRequest.organization_id == organization_id,
            JoinRequest.status == JoinRequestStatusEnum.pending,
        )
        .values(status=JoinRequestStatusEnum.cancelled)
        .returning(JoinRequest.id)
    )
    request_ids = list(cancelled)
    if request_ids:
        await db_session.execute(
            delete(Notification).where(
                Notification.type == NotificationTypeEnum.join_request_received,
                Notification.payload["join_request_id"].as_integer().in_(request_ids),
            )
        )


async def _join(db_session: AsyncSession, invitation: OrganizationInvitation) -> None:
    organization_id = invitation.organization_id
    if await get_user_membership(db_session, invitation.user_id, organization_id) is not None:
        raise errors.already_organization_member()
    # Організацію й запрошення вже заблоковано, тепер запрошеного, як і під час прийняття
    # заявки на вступ: паралельні вступи до різних організацій рахують членства по черзі.
    # Під час запрошення ліміт не перевіряється: запрошений може звільнити місце, вийшовши
    # з іншої організації, а той, хто запрошує, не дізнається, скільки в нього організацій
    await lock_user(db_session, invitation.user_id)
    await ensure_organization_limit(db_session, invitation.user_id)
    role = await _granted_role(db_session, invitation)
    if role is None:
        # Роль із запрошення недоступна (її видалили, або той, хто запросив, уже не може її
        # дати): вступ із базовою роллю, і запрошення в відповіді показує саме її
        invitation.role_id = None
        role = await get_system_role(db_session, organization_id, OrgMemberRoleEnum.member)
    db_session.add(
        OrganizationMember(organization_id=organization_id, user_id=invitation.user_id, role=role)
    )
    # Як і після прийнятої заявки: кабінет починається порожнім, без сповіщень з
    # попереднього членства
    await delete_organization_notifications(db_session, invitation.user_id, organization_id)
    await _cancel_pending_join_request(db_session, invitation.user_id, organization_id)


async def answer_invitation(
    db_session: AsyncSession, user_id: int, invitation_id: int, data: InvitationAnswer
) -> OrganizationInvitation:
    # Без блокування: лише щоб дізнатися організацію, а вона в запрошення не змінюється
    found = await db_session.get(OrganizationInvitation, invitation_id)
    # Чуже запрошення для користувача не існує
    if found is None or found.user_id != user_id:
        raise errors.invitation_not_found()
    # Відповісти можна лише на запрошення на розгляді, тож на інші й організацію не блокуємо:
    # інакше колишній запрошений повторними запитами тримав би чужу організацію. Після
    # блокування статус перевіряється ще раз
    if found.status != InvitationStatusEnum.pending:
        raise errors.invitation_already_answered()

    # Спершу організація, потім запрошення: в тому ж порядку, що й відкликання (там
    # організацію блокує require_permission), тож вони не чекатимуть одне одного по колу
    organization = await db_session.scalar(
        select(Organization)
        .where(Organization.id == found.organization_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    invitation = await _lock_invitation(db_session, invitation_id)
    if invitation is None or organization is None:
        raise errors.invitation_not_found()
    if invitation.status != InvitationStatusEnum.pending:
        raise errors.invitation_already_answered()

    if data.status == InvitationStatusEnum.accepted:
        # До заблокованої організації не вступають; відхилити запрошення можна завжди
        if organization.status != OrgStatusEnum.approved:
            raise errors.organization_blocked()
        await _join(db_session, invitation)

    invitation.status = data.status
    invitation.responded_at = datetime.now(UTC)
    invitee = await db_session.get(User, user_id)
    await _notify_inviter(db_session, invitation, invitee, organization.name)
    await _delete_received_notification(db_session, invitation)
    try:
        await db_session.commit()
    except IntegrityError as error:
        # Паралельно прийняли заявку цього користувача на вступ
        await db_session.rollback()
        if violated_constraint(error) == MEMBERSHIP_PRIMARY_KEY:
            raise errors.already_organization_member() from error
        raise
    return await _load(db_session, invitation_id)


async def close_pending_invitations(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> None:
    """Відкликає запрошення користувача, що став учасником інакше (прийнята заявка на вступ).

    Як і create_notification, зберігає commit того, хто викликав.
    """
    await db_session.execute(
        update(OrganizationInvitation)
        .where(
            OrganizationInvitation.user_id == user_id,
            OrganizationInvitation.organization_id == organization_id,
            OrganizationInvitation.status == InvitationStatusEnum.pending,
        )
        .values(status=InvitationStatusEnum.revoked, responded_at=datetime.now(UTC))
    )
    await db_session.execute(
        delete(Notification).where(
            Notification.user_id == user_id,
            Notification.type == NotificationTypeEnum.organization_invitation_received,
            Notification.payload["organization_id"].as_integer() == organization_id,
        )
    )
