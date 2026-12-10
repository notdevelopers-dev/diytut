"""Запрошення до організації: з боку організації (/organizations/{id}/invitations) і
відповідь запрошеного (/invitations/{id})."""

from typing import Annotated

from fastapi import APIRouter, Path, Query, status

from app.auth import CurrentUserId
from app.db import DbSessionDep
from app.schemas.organization_invitations import (
    InvitationAnswer,
    InvitationCreate,
    InvitationPage,
    InvitationRead,
)
from app.schemas.users import MAX_BIGINT, MAX_INT32
from app.services import organization_invitations as service

# Монтується під /organizations
router = APIRouter()
# Монтується під /invitations
answers_router = APIRouter()

OrganizationId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]
InvitationId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]


@router.post("/{organization_id}/invitations", status_code=status.HTTP_201_CREATED)
async def create_invitation(
    organization_id: OrganizationId,
    data: InvitationCreate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> InvitationRead:
    invitation = await service.create_invitation(db_session, user_id, organization_id, data)
    return InvitationRead.of(invitation)


@router.get("/{organization_id}/invitations")
async def list_invitations(
    organization_id: OrganizationId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> InvitationPage:
    invitations, total = await service.list_organization_invitations(
        db_session, user_id, organization_id, limit=limit, offset=offset
    )
    return InvitationPage(items=[InvitationRead.of(item) for item in invitations], total=total)


@router.delete(
    "/{organization_id}/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def revoke_invitation(
    organization_id: OrganizationId,
    invitation_id: InvitationId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> None:
    await service.revoke_invitation(db_session, user_id, organization_id, invitation_id)


@answers_router.patch("/{invitation_id}")
async def answer_invitation(
    invitation_id: InvitationId,
    data: InvitationAnswer,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> InvitationRead:
    invitation = await service.answer_invitation(db_session, user_id, invitation_id, data)
    return InvitationRead.of(invitation)
