from typing import Annotated

from fastapi import APIRouter, Path, Query, status

from app.auth import CurrentUserId
from app.db import DbSessionDep
from app.schemas.organizations import (
    OrganizationDraftCreate,
    OrganizationDraftPage,
    OrganizationDraftRead,
    OrganizationDraftUpdate,
    OrganizationRead,
)
from app.schemas.users import MAX_BIGINT, MAX_INT32
from app.services import organization_drafts as service

router = APIRouter()

DraftId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_organization_draft(
    data: OrganizationDraftCreate, db_session: DbSessionDep, user_id: CurrentUserId
) -> OrganizationDraftRead:
    draft = await service.create_draft(db_session, user_id, data)
    return OrganizationDraftRead.model_validate(draft)


@router.get("")
async def list_organization_drafts(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> OrganizationDraftPage:
    drafts, total = await service.list_drafts(db_session, user_id, limit=limit, offset=offset)
    return OrganizationDraftPage(
        items=[OrganizationDraftRead.model_validate(draft) for draft in drafts], total=total
    )


@router.get("/{draft_id}")
async def read_organization_draft(
    draft_id: DraftId, db_session: DbSessionDep, user_id: CurrentUserId
) -> OrganizationDraftRead:
    draft = await service.get_draft(db_session, user_id, draft_id)
    return OrganizationDraftRead.model_validate(draft)


@router.patch("/{draft_id}")
async def update_organization_draft(
    draft_id: DraftId,
    data: OrganizationDraftUpdate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> OrganizationDraftRead:
    draft = await service.update_draft(db_session, user_id, draft_id, data)
    return OrganizationDraftRead.model_validate(draft)


@router.delete("/{draft_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_organization_draft(
    draft_id: DraftId, db_session: DbSessionDep, user_id: CurrentUserId
) -> None:
    await service.delete_draft(db_session, user_id, draft_id)


@router.post("/{draft_id}/submit", status_code=status.HTTP_201_CREATED)
async def submit_organization_draft(
    draft_id: DraftId, db_session: DbSessionDep, user_id: CurrentUserId
) -> OrganizationRead:
    organization = await service.submit_draft(db_session, user_id, draft_id)
    return OrganizationRead.model_validate(organization)
