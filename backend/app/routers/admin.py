from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Body, Depends, Path, Query, status

from app.auth import CurrentUserId
from app.db import DbSessionDep
from app.models import OrgStatusEnum, ProjectStatusEnum
from app.schemas.admin import (
    AdminActionPage,
    AdminActionRead,
    AdminProjectListItem,
    AdminProjectPage,
    DailyLogins,
    LoginEventPage,
    LoginEventRead,
    LoginStats,
    ModerationRequest,
    ModerationRevert,
    OrganizationRequest,
    OrganizationRequestPage,
    OrganizationReview,
)
from app.schemas.stats import AdminStatsRead
from app.schemas.users import MAX_BIGINT, MAX_INT32
from app.services import admin as service
from app.services import admin_actions as actions_service
from app.services import logins as logins_service
from app.services import moderation as moderation_service
from app.services import stats as stats_service


async def get_current_admin_id(db_session: DbSessionDep, user_id: CurrentUserId) -> int:
    return await service.require_platform_admin(db_session, user_id)


CurrentAdminId = Annotated[int, Depends(get_current_admin_id)]
OrganizationId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]
ProjectId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]
# Розблокування й повернення проєкту: тіло з коментарем можна не надсилати зовсім
OptionalRevert = Annotated[ModerationRevert, Body(default_factory=ModerationRevert)]

# Кожен ендпоінт адмін-панелі доступний лише адміністраторам платформи
router = APIRouter(dependencies=[Depends(get_current_admin_id)])


@router.get("/organizations")
async def list_organization_requests(
    db_session: DbSessionDep,
    status: OrgStatusEnum | None = None,
    search: Annotated[str | None, Query(max_length=200)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> OrganizationRequestPage:
    organizations, total = await service.list_organization_requests(
        db_session, status, search, limit, offset
    )
    return OrganizationRequestPage(
        items=[OrganizationRequest.model_validate(o) for o in organizations], total=total
    )


@router.get("/organizations/{organization_id}")
async def read_organization_request(
    db_session: DbSessionDep, organization_id: OrganizationId
) -> OrganizationRequest:
    organization = await service.get_organization_request(db_session, organization_id)
    return OrganizationRequest.model_validate(organization)


@router.post("/organizations/{organization_id}/review")
async def review_organization_request(
    review: OrganizationReview,
    db_session: DbSessionDep,
    admin_id: CurrentAdminId,
    organization_id: OrganizationId,
) -> OrganizationRequest:
    organization = await service.review_organization(db_session, admin_id, organization_id, review)
    return OrganizationRequest.model_validate(organization)


@router.post("/organizations/{organization_id}/block")
async def block_organization(
    data: ModerationRequest,
    db_session: DbSessionDep,
    admin_id: CurrentAdminId,
    organization_id: OrganizationId,
) -> OrganizationRequest:
    organization = await moderation_service.block_organization(
        db_session, admin_id, organization_id, data.reason
    )
    return OrganizationRequest.model_validate(organization)


@router.post("/organizations/{organization_id}/unblock")
async def unblock_organization(
    db_session: DbSessionDep,
    admin_id: CurrentAdminId,
    organization_id: OrganizationId,
    data: OptionalRevert,
) -> OrganizationRequest:
    organization = await moderation_service.unblock_organization(
        db_session, admin_id, organization_id, data.reason
    )
    return OrganizationRequest.model_validate(organization)


@router.get("/projects")
async def list_projects(
    db_session: DbSessionDep,
    status: ProjectStatusEnum | None = None,
    organization_id: Annotated[int | None, Query(gt=0, le=MAX_BIGINT)] = None,
    search: Annotated[str | None, Query(max_length=200)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> AdminProjectPage:
    projects, total = await moderation_service.list_projects(
        db_session,
        status=status,
        organization_id=organization_id,
        search=search,
        limit=limit,
        offset=offset,
    )
    return AdminProjectPage(
        items=[AdminProjectListItem.for_viewer(p, show_details=True) for p in projects],
        total=total,
    )


@router.post("/projects/{project_id}/hide")
async def hide_project(
    data: ModerationRequest,
    db_session: DbSessionDep,
    admin_id: CurrentAdminId,
    project_id: ProjectId,
) -> AdminProjectListItem:
    project = await moderation_service.hide_project(db_session, admin_id, project_id, data.reason)
    return AdminProjectListItem.for_viewer(project, show_details=True)


@router.post("/projects/{project_id}/unhide")
async def unhide_project(
    db_session: DbSessionDep,
    admin_id: CurrentAdminId,
    project_id: ProjectId,
    data: OptionalRevert,
) -> AdminProjectListItem:
    project = await moderation_service.unhide_project(db_session, admin_id, project_id, data.reason)
    return AdminProjectListItem.for_viewer(project, show_details=True)


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    data: ModerationRequest,
    db_session: DbSessionDep,
    admin_id: CurrentAdminId,
    project_id: ProjectId,
) -> None:
    await moderation_service.delete_project(db_session, admin_id, project_id, data.reason)


@router.delete("/projects/{project_id}/photo")
async def remove_project_photo(
    data: ModerationRequest,
    db_session: DbSessionDep,
    admin_id: CurrentAdminId,
    project_id: ProjectId,
) -> AdminProjectListItem:
    project = await moderation_service.remove_project_photo(
        db_session, admin_id, project_id, data.reason
    )
    return AdminProjectListItem.for_viewer(project, show_details=True)


@router.get("/actions")
async def list_admin_actions(
    db_session: DbSessionDep,
    organization_id: Annotated[int | None, Query(gt=0, le=MAX_BIGINT)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> AdminActionPage:
    actions, total = await actions_service.list_admin_actions(
        db_session, organization_id=organization_id, limit=limit, offset=offset
    )
    return AdminActionPage(items=[AdminActionRead.model_validate(a) for a in actions], total=total)


@router.get("/stats")
async def platform_stats(db_session: DbSessionDep) -> AdminStatsRead:
    return await stats_service.get_admin_stats(db_session)


@router.get("/stats/logins")
async def login_stats(
    db_session: DbSessionDep, date_from: date | None = None, date_to: date | None = None
) -> LoginStats:
    date_from, date_to = await logins_service.resolve_period(db_session, date_from, date_to)
    total, unique_users, by_day = await logins_service.get_login_stats(
        db_session, date_from, date_to
    )
    days = []
    for shift in range((date_to - date_from).days + 1):
        day = date_from + timedelta(days=shift)
        logins, users = by_day.get(day, (0, 0))
        days.append(DailyLogins(date=day, logins=logins, unique_users=users))
    return LoginStats(
        date_from=date_from,
        date_to=date_to,
        timezone=logins_service.STATS_TIMEZONE,
        total_logins=total,
        unique_users=unique_users,
        days=days,
    )


@router.get("/stats/logins/recent")
async def list_recent_logins(
    db_session: DbSessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> LoginEventPage:
    events, total = await logins_service.list_recent_logins(db_session, limit, offset)
    return LoginEventPage(items=[LoginEventRead.model_validate(e) for e in events], total=total)
