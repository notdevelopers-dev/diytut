"""Склад організації: список учасників, видалення й вихід (задача 505).

Роль учасника змінює app.services.organization_roles.set_member_role. Власника не можна ні
видалити, ні вивести з організації: передачі власності поки немає, а без власника
організацією ніхто не керуватиме.
"""

from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.models import NotificationTypeEnum, OrganizationMember, OrgPermissionEnum, User
from app.notifications import create_notification, delete_organization_notifications
from app.services.organization_roles import check_within_actor, lock_member
from app.services.organizations import (
    get_user_membership,
    require_membership,
    require_permission,
)
from app.services.projects import _escape_like


def _members_query(organization_id: int, search: str | None) -> Select[tuple[OrganizationMember]]:
    query = (
        select(OrganizationMember)
        .join(User, User.id == OrganizationMember.user_id)
        .where(OrganizationMember.organization_id == organization_id)
    )
    if search and search.strip():
        pattern = f"%{_escape_like(search.strip())}%"
        query = query.where(
            or_(
                User.first_name.ilike(pattern),
                User.last_name.ilike(pattern),
                User.nickname.ilike(pattern),
            )
        )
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
