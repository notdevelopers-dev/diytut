"""Хто бачить дані волонтера: картку й відгуки організацій про нього (R-26, NF-04).

Окремий модуль, бо потрібен і картці, і відгукам, а картка вже імпортує відгуки.
"""

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    JoinRequest,
    JoinRequestStatusEnum,
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgPermissionEnum,
    OrgStatusEnum,
    ProjectInvitation,
    User,
)
from app.schemas.users import latest_adult_birth_date, today_kyiv
from app.services.organizations import role_grants_any

# Скасовану заявку волонтер відкликав сам, тож доступу до своїх даних вона не дає
VISIBLE_REQUEST_STATUSES = (
    JoinRequestStatusEnum.pending,
    JoinRequestStatusEnum.accepted,
    JoinRequestStatusEnum.rejected,
)


async def can_view_volunteer(db_session: AsyncSession, viewer_id: int, volunteer_id: int) -> bool:
    """Сам волонтер або учасник схваленої організації з правом review_requests чи
    leave_reviews, якщо волонтер подавав заявку до цієї організації (на вступ чи на її
    проєкт) або є її учасником. Неіснуючий volunteer_id для сторонніх нічим не відрізняється.

    Підбір (app/models/matching.py) додає учасників схваленої організації з правом
    review_requests, якщо повнолітній волонтер погодився на пропозиції (open_to_offers) або
    організація вже надсилала йому запрошення.
    """
    if viewer_id == volunteer_id:
        return True
    applied_to = select(JoinRequest.organization_id).where(
        JoinRequest.user_id == volunteer_id,
        JoinRequest.status.in_(VISIBLE_REQUEST_STATUSES),
    )
    member_of = select(OrganizationMember.organization_id).where(
        OrganizationMember.user_id == volunteer_id
    )
    open_to_offers = (
        select(User.id)
        .where(
            User.id == volunteer_id,
            User.open_to_offers,
            User.birth_date <= latest_adult_birth_date(today_kyiv()),
        )
        .exists()
    )
    invited_by = select(ProjectInvitation.organization_id).where(
        ProjectInvitation.user_id == volunteer_id
    )
    found = await db_session.scalar(
        select(OrganizationMember.organization_id)
        .join(OrganizationMember.organization)
        .join(OrganizationRole, OrganizationRole.id == OrganizationMember.role_id)
        .where(
            OrganizationMember.user_id == viewer_id,
            Organization.status == OrgStatusEnum.approved,
            or_(
                and_(
                    role_grants_any(
                        OrgPermissionEnum.review_requests, OrgPermissionEnum.leave_reviews
                    ),
                    or_(
                        OrganizationMember.organization_id.in_(applied_to),
                        OrganizationMember.organization_id.in_(member_of),
                    ),
                ),
                and_(
                    role_grants_any(OrgPermissionEnum.review_requests),
                    or_(open_to_offers, OrganizationMember.organization_id.in_(invited_by)),
                ),
            ),
        )
        .limit(1)
    )
    return found is not None
