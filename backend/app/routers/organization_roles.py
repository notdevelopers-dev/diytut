"""Ролі організації та призначення ролей учасникам (задача 508)."""

from typing import Annotated

from fastapi import APIRouter, Path, status

from app.auth import CurrentUserId
from app.db import DbSessionDep
from app.schemas.organizations import (
    MemberRoleUpdate,
    OrganizationMemberRead,
    OrganizationRoleCreate,
    OrganizationRoleRead,
    OrganizationRoleUpdate,
)
from app.schemas.users import MAX_BIGINT
from app.services import organization_roles as service

router = APIRouter()

OrganizationId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]
RoleId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]
MemberId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]


@router.get("/{organization_id}/roles")
async def list_roles(
    organization_id: OrganizationId, db_session: DbSessionDep, user_id: CurrentUserId
) -> list[OrganizationRoleRead]:
    roles = await service.list_roles(db_session, user_id, organization_id)
    return [OrganizationRoleRead.from_role(role, count) for role, count in roles]


@router.post("/{organization_id}/roles", status_code=status.HTTP_201_CREATED)
async def create_role(
    organization_id: OrganizationId,
    data: OrganizationRoleCreate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> OrganizationRoleRead:
    role = await service.create_role(db_session, user_id, organization_id, data)
    # Нова роль: учасників у неї ще немає
    return OrganizationRoleRead.from_role(role, 0)


@router.patch("/{organization_id}/roles/{role_id}")
async def update_role(
    organization_id: OrganizationId,
    role_id: RoleId,
    data: OrganizationRoleUpdate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> OrganizationRoleRead:
    role, count = await service.update_role(db_session, user_id, organization_id, role_id, data)
    return OrganizationRoleRead.from_role(role, count)


@router.delete("/{organization_id}/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(
    organization_id: OrganizationId,
    role_id: RoleId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> None:
    await service.delete_role(db_session, user_id, organization_id, role_id)


@router.patch("/{organization_id}/members/{member_id}")
async def set_member_role(
    organization_id: OrganizationId,
    member_id: MemberId,
    data: MemberRoleUpdate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> OrganizationMemberRead:
    member = await service.set_member_role(db_session, user_id, organization_id, member_id, data)
    return OrganizationMemberRead.from_membership(member)
