"""Склад організації: список учасників, видалення, вихід і передача власності (задача 505).

Роль учасника змінює app.services.organization_roles.set_member_role. Власника не можна ні
видалити, ні вивести з організації: без власника організацією ніхто не керуватиме. Спершу
він передає власність іншому учаснику (transfer_ownership), а сам стає адміністратором.
"""

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.db import search_filter
from app.models import (
    NotificationTypeEnum,
    OrganizationMember,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
    User,
)
from app.models.user import USER_SEARCH_COLUMNS
from app.notifications import create_notification, delete_organization_notifications
from app.services.organization_roles import check_within_actor, lock_member, notify_role_changed
from app.services.organizations import (
    get_system_role,
    get_user_membership,
    require_membership,
    require_permission,
)


def _members_query(organization_id: int, search: str | None) -> Select[tuple[OrganizationMember]]:
    query = (
        select(OrganizationMember)
        .join(User, User.id == OrganizationMember.user_id)
        .where(OrganizationMember.organization_id == organization_id)
    )
    matches = search_filter(search, *USER_SEARCH_COLUMNS)
    if matches is not None:
        query = query.where(matches)
    return query


async def list_members(
    db_session: AsyncSession,
    user_id: int,
    organization_id: int,
    *,
    search: str | None,
    limit: int,
    offset: int,
) -> tuple[list[OrganizationMember], int]:
    """Учасники організації з ролями, від давніших; бачить будь-який учасник.

    Контактів у списку немає, як і в заявках: склад команди не потребує окремого права.
    """
    await require_membership(db_session, user_id, organization_id)
    query = _members_query(organization_id, search)
    total = await db_session.scalar(select(func.count()).select_from(query.subquery()))
    members = await db_session.scalars(
        query.options(
            joinedload(OrganizationMember.user, innerjoin=True),
            joinedload(OrganizationMember.role, innerjoin=True),
        )
        .order_by(OrganizationMember.joined_at, OrganizationMember.user_id)
        .limit(limit)
        .offset(offset)
    )
    return list(members), total or 0


async def remove_member(
    db_session: AsyncSession, user_id: int, organization_id: int, member_id: int
) -> None:
    """Видаляє учасника з організації; він отримує сповіщення member_removed."""
    actor = await require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.manage_members,
        errors.not_member_manager,
        lock=True,
    )
    member = await lock_member(db_session, organization_id, member_id)
    if member.role.is_owner:
        raise errors.owner_cannot_be_removed()
    # Видалити можна лише того, у кого немає прав, яких немає в самого
    check_within_actor(actor, member.role)

    await db_session.delete(member)
    await delete_organization_notifications(db_session, member_id, organization_id)
    # Себе видаляють так само, як виходять: сповіщати нема про що
    if member_id != user_id:
        create_notification(
            db_session,
            member_id,
            NotificationTypeEnum.member_removed,
            "Вас видалено з організації",
            f"Організація «{actor.organization.name}» видалила вас зі складу учасників.",
            payload={"organization_id": organization_id},
        )
    await db_session.commit()


async def leave_organization(db_session: AsyncSession, user_id: int, organization_id: int) -> None:
    """Учасник сам виходить з організації; власник вийти не може."""
    membership = await get_user_membership(db_session, user_id, organization_id, lock=True)
    if membership is None:
        raise errors.not_organization_member()
    if membership.role.is_owner:
        raise errors.owner_cannot_leave()
    # Вийти можна й із заблокованої організації: це нічого в ній не змінює
    await db_session.delete(membership)
    await delete_organization_notifications(db_session, user_id, organization_id)
    await db_session.commit()


async def transfer_ownership(
    db_session: AsyncSession, user_id: int, organization_id: int, new_owner_id: int
) -> OrganizationMember:
    """Власник передає власність іншому учаснику, а сам стає адміністратором.

    Власник в організації один: обидві ролі змінюються в одній транзакції, під блокуванням
    організації, тож паралельна передача чи зміна ролей не дасть двох власників чи жодного.
    """
    # Блокує організацію, потім членство власника, як і всі зміни складу й ролей
    owner = await get_user_membership(db_session, user_id, organization_id, lock=True)
    if owner is None:
        raise errors.membership_not_found(organization_id)
    if not owner.role.is_owner:
        raise errors.not_organization_owner()
    if owner.organization.status == OrgStatusEnum.blocked:
        raise errors.organization_blocked()
    if new_owner_id == user_id:
        raise errors.ownership_transfer_to_self()

    new_owner = await lock_member(db_session, organization_id, new_owner_id)
    owner_role = owner.role
    admin_role = await get_system_role(db_session, organization_id, OrgMemberRoleEnum.admin)
    owner.role = admin_role
    new_owner.role = owner_role
    notify_role_changed(db_session, owner.organization, new_owner_id, owner_role.name)
    await db_session.commit()
    return new_owner
