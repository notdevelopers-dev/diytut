"""Склад організації: список учасників, видалення й вихід (задача 505)."""

from typing import Annotated

from fastapi import APIRouter, Path, Query, status

from app.auth import CurrentUserId
from app.db import DbSessionDep
from app.schemas.organizations import OrganizationMemberListItem, OrganizationMemberPage
from app.schemas.users import MAX_BIGINT, MAX_INT32
from app.services import organization_members as service

router = APIRouter()

OrganizationId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]
MemberId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]


@router.get("/{organization_id}/members")
async def list_members(
    organization_id: OrganizationId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    # Пошук за ім'ям, прізвищем чи нікнеймом
    search: Annotated[str | None, Query(max_length=200)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> OrganizationMemberPage:
    members, total = await service.list_members(
        db_session, user_id, organization_id, search=search, limit=limit, offset=offset
    )
    return OrganizationMemberPage(
        items=[OrganizationMemberListItem.from_membership(member) for member in members],
        total=total,
    )


@router.delete("/{organization_id}/members/{member_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(
    organization_id: OrganizationId,
    member_id: MemberId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> None:
    await service.remove_member(db_session, user_id, organization_id, member_id)


@router.post("/{organization_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
async def leave_organization(
    organization_id: OrganizationId, db_session: DbSessionDep, user_id: CurrentUserId
) -> None:
    await service.leave_organization(db_session, user_id, organization_id)
