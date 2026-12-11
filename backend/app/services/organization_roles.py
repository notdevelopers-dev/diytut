"""Ролі й права учасників організації (задачі 508, 505).

Кожна організація має вбудовані ролі (OrgMemberRoleEnum) і власні ролі з набором прав.
Усі зміни ролей блокують спершу організацію, потім членство того, хто їх змінює
(get_user_membership(lock=True)), тож у межах однієї організації вони виконуються по черзі,
а членства інших учасників блокують уже тримаючи організацію.

Власник: його роль не змінюється й не видаляється, а призначити роль власника не можна, тож
власник в організації завжди один. Змінює власника лише передача власності
(app.services.organization_members.transfer_ownership): попередній стає адміністратором.
"""

from sqlalchemy import exists, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.db import violated_constraint
from app.models import (
    NotificationTypeEnum,
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
)
from app.notifications import create_notification
from app.schemas.organizations import (
    MemberRoleUpdate,
    OrganizationRoleCreate,
    OrganizationRoleUpdate,
)
from app.services.organizations import (
    get_system_role,
    require_membership,
    require_permission,
)

ROLE_NAME_INDEX = "uq_organization_roles_organization_id_name"
# Власних ролей в організації не більше: список ролей віддається без пагінації
MAX_CUSTOM_ROLES = 20


async def _require_role_manager(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> OrganizationMember:
    return await require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.assign_roles,
        errors.not_role_manager,
        lock=True,
    )


async def _lock_role(
    db_session: AsyncSession, organization_id: int, role_id: int
) -> OrganizationRole | None:
    return await db_session.scalar(
        select(OrganizationRole)
        .where(OrganizationRole.id == role_id, OrganizationRole.organization_id == organization_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def check_within_actor(actor: OrganizationMember, role: OrganizationRole) -> None:
    # Керувати можна лише ролями, усі права яких є в того, хто керує: так не можна ні
    # підвищити когось вище за себе, ні понизити того, хто має більше прав
    if not role.effective_permissions <= actor.role.effective_permissions:
        raise errors.role_above_actor()


def _check_grantable(actor: OrganizationMember, permissions: list[OrgPermissionEnum]) -> None:
    if not set(permissions) <= actor.role.effective_permissions:
        raise errors.permission_not_held()


async def get_assignable_role(
    db_session: AsyncSession, actor: OrganizationMember, organization_id: int, role_id: int
) -> OrganizationRole:
    """Роль цієї організації, яку actor може призначити учаснику; заблокована до кінця запиту.

    Блокування: роль не видалять і не змінять її права, доки призначення не збережено.
    """
    role = await _lock_role(db_session, organization_id, role_id)
    if role is None:
        raise errors.unknown_role()
    if role.is_owner:
        raise errors.owner_role_immutable()
    check_within_actor(actor, role)
    return role


async def lock_member(
    db_session: AsyncSession, organization_id: int, member_id: int
) -> OrganizationMember:
    """Членство учасника разом із роллю, заблоковане до кінця запиту; не учасник — 404."""
    member = await db_session.scalar(
        select(OrganizationMember)
        .options(joinedload(OrganizationMember.role, innerjoin=True))
        .where(
            OrganizationMember.organization_id == organization_id,
            OrganizationMember.user_id == member_id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if member is None:
        raise errors.member_not_found()
    return member


def notify_role_changed(
    db_session: AsyncSession, organization: Organization, user_id: int, role_name: str
) -> None:
    create_notification(
        db_session,
        user_id,
        NotificationTypeEnum.member_role_changed,
        "Роль в організації змінено",
        f"Ваша роль в організації «{organization.name}» тепер «{role_name}».",
        payload={"organization_id": organization.id},
        audience_organization_id=organization.id,
    )


async def _members_count(db_session: AsyncSession, role_id: int) -> int:
    count = await db_session.scalar(
        select(func.count())
        .select_from(OrganizationMember)
        .where(OrganizationMember.role_id == role_id)
    )
    return count or 0


async def _save_role(db_session: AsyncSession, role: OrganizationRole) -> None:
    try:
        await db_session.commit()
    except IntegrityError as error:
        # Назву зайняли, зокрема паралельним запитом; регістр не враховується
        await db_session.rollback()
        if violated_constraint(error) == ROLE_NAME_INDEX:
            raise errors.role_name_taken() from error
        raise
    await db_session.refresh(role)


async def list_roles(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> list[tuple[OrganizationRole, int]]:
    """Ролі організації з кількістю учасників: вбудовані спершу, далі власні від давніших.

    Бачить будь-який учасник: щоб знати, які ролі є і хто що може.
    """
    await require_membership(db_session, user_id, organization_id)
    counts = (
        select(OrganizationMember.role_id, func.count().label("members_count"))
        .where(OrganizationMember.organization_id == organization_id)
        .group_by(OrganizationMember.role_id)
        .subquery()
    )
    rows = await db_session.execute(
        select(OrganizationRole, func.coalesce(counts.c.members_count, 0))
        .outerjoin(counts, counts.c.role_id == OrganizationRole.id)
        .where(OrganizationRole.organization_id == organization_id)
        # Порядок enum у БД: owner, admin, member
        .order_by(OrganizationRole.system_key.asc().nulls_last(), OrganizationRole.id)
    )
    return [(role, count) for role, count in rows]


async def create_role(
    db_session: AsyncSession, user_id: int, organization_id: int, data: OrganizationRoleCreate
) -> OrganizationRole:
    actor = await _require_role_manager(db_session, user_id, organization_id)
    _check_grantable(actor, data.permissions)

    # Організацію заблоковано разом із членством, тож паралельне створення не перевищить ліміт
    custom_roles = await db_session.scalar(
        select(func.count())
        .select_from(OrganizationRole)
        .where(
            OrganizationRole.organization_id == organization_id,
            OrganizationRole.system_key.is_(None),
        )
    )
    if (custom_roles or 0) >= MAX_CUSTOM_ROLES:
        raise errors.too_many_roles(MAX_CUSTOM_ROLES)

    role = OrganizationRole(
        organization_id=organization_id,
        name=data.name,
        permissions=[permission.value for permission in data.permissions],
    )
    db_session.add(role)
    await _save_role(db_session, role)
    return role


async def update_role(
    db_session: AsyncSession,
    user_id: int,
    organization_id: int,
    role_id: int,
    data: OrganizationRoleUpdate,
) -> tuple[OrganizationRole, int]:
    """Змінює назву чи права ролі, зокрема вбудованих адміністратора й учасника."""
    actor = await _require_role_manager(db_session, user_id, organization_id)
    role = await _lock_role(db_session, organization_id, role_id)
    if role is None:
        raise errors.role_not_found()
    if role.is_owner:
        raise errors.owner_role_immutable()
    check_within_actor(actor, role)

    changes = data.model_dump(exclude_unset=True)
    if "permissions" in changes:
        _check_grantable(actor, data.permissions or [])
        role.permissions = [permission.value for permission in data.permissions or []]
    if "name" in changes:
        role.name = changes["name"]
    await _save_role(db_session, role)
    return role, await _members_count(db_session, role.id)


async def delete_role(
    db_session: AsyncSession, user_id: int, organization_id: int, role_id: int
) -> None:
    """Видаляє власну роль; її учасники отримують базову роль «Учасник»."""
    actor = await _require_role_manager(db_session, user_id, organization_id)
    role = await _lock_role(db_session, organization_id, role_id)
    if role is None:
        raise errors.role_not_found()
    if role.is_owner:
        raise errors.owner_role_immutable()
    # Адміністратор і учасник є в кожній організації: на базову роль переходять учасники
    # видалених ролей, а ключі ролей віддаються фронтенду
    if role.system_key is not None:
        raise errors.builtin_role_not_deletable()
    check_within_actor(actor, role)

    base_role = await get_system_role(db_session, organization_id, OrgMemberRoleEnum.member)
    # Учасники ролі переходять на базову, а її права власник міг розширити: без цієї
    # перевірки видалення ролі (зокрема власної) видавало б права, яких у виконавця немає.
    # Роль без учасників нікому прав не додає, тож її видалити можна
    has_members = await db_session.scalar(
        select(exists().where(OrganizationMember.role_id == role.id))
    )
    if has_members:
        check_within_actor(actor, base_role)
    moved = await db_session.scalars(
        update(OrganizationMember)
        .where(OrganizationMember.role_id == role.id)
        .values(role_id=base_role.id)
        .returning(OrganizationMember.user_id)
    )
    # Учасники видаленої ролі дізнаються про нову; той, хто видаляє, знає й так
    for member_id in moved.all():
        if member_id != user_id:
            notify_role_changed(db_session, actor.organization, member_id, base_role.name)
    await db_session.delete(role)
    await db_session.commit()


async def set_member_role(
    db_session: AsyncSession,
    user_id: int,
    organization_id: int,
    member_id: int,
    data: MemberRoleUpdate,
) -> OrganizationMember:
    """Призначає учаснику іншу роль. Роль власника не змінюється й не призначається."""
    actor = await _require_role_manager(db_session, user_id, organization_id)
    member = await lock_member(db_session, organization_id, member_id)
    if member.role.is_owner:
        raise errors.owner_membership_immutable()
    check_within_actor(actor, member.role)
    new_role = await get_assignable_role(db_session, actor, organization_id, data.role_id)

    if new_role.id != member.role_id:
        member.role = new_role
        if member_id != user_id:
            notify_role_changed(db_session, actor.organization, member_id, new_role.name)
        await db_session.commit()
    return member
