from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, status

from app import errors
from app.auth import CurrentUserId, OptionalUserId
from app.db import DbSessionDep, SearchQuery
from app.models import (
    JoinRequestTargetEnum,
    OrganizationMember,
    OrgPermissionEnum,
    ProjectStatusEnum,
)
from app.schemas.feedbacks import OrganizationFeedbackItem, OrganizationFeedbackPage
from app.schemas.join_requests import (
    IgnoredUserPage,
    IgnoredUserRead,
    JoinRequestCreate,
    JoinRequestRead,
    JoinRequestsSort,
    OrganizationJoinRequestPage,
    OrganizationJoinRequestRead,
    OrganizationJoinRequestsFilter,
)
from app.schemas.organizations import (
    OrganizationCreate,
    OrganizationDetailRead,
    OrganizationListItem,
    OrganizationPage,
    OrganizationProfile,
    OrganizationRead,
    OrganizationUpdate,
)
from app.schemas.projects import ProjectListItem, ProjectPage
from app.schemas.users import MAX_BIGINT, MAX_INT32
from app.services import join_requests as join_requests_service
from app.services import organization_reputation as reputation_service
from app.services import organizations as service
from app.services import project_join_requests as project_join_requests_service
from app.services import projects as projects_service

router = APIRouter()

OrganizationId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]


# Яку з організацій користувача стосується запит до /me; без параметра — організація
# за замовчуванням
OwnOrganizationId = Annotated[int | None, Query(gt=0, le=MAX_BIGINT)]


async def get_current_membership(
    db_session: DbSessionDep, user_id: CurrentUserId, organization_id: OwnOrganizationId = None
) -> OrganizationMember:
    return await service.require_membership(db_session, user_id, organization_id)


async def get_editor_membership(
    db_session: DbSessionDep, user_id: CurrentUserId, organization_id: OwnOrganizationId = None
) -> OrganizationMember:
    return await service.require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.edit_organization,
        errors.not_organization_editor,
        lock=True,
    )


async def get_reviewer_membership(
    db_session: DbSessionDep, user_id: CurrentUserId, organization_id: OwnOrganizationId = None
) -> OrganizationMember:
    return await service.require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
        lock=True,
    )


# Читати профіль може будь-який учасник, змінювати — лише з правом редагувати організацію
CurrentMembership = Annotated[OrganizationMember, Depends(get_current_membership)]
EditorMembership = Annotated[OrganizationMember, Depends(get_editor_membership)]
# Змінювати рішення щодо заявок (ігнор) — з правом розглядати заявки, у незаблокованій
ReviewerMembership = Annotated[OrganizationMember, Depends(get_reviewer_membership)]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_organization(
    data: OrganizationCreate, db_session: DbSessionDep, user_id: CurrentUserId
) -> OrganizationRead:
    organization = await service.create_organization(db_session, user_id, data)
    return OrganizationRead.model_validate(organization)


@router.get("")
async def list_organizations(
    db_session: DbSessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
    city_id: Annotated[int | None, Query(gt=0, le=MAX_INT32)] = None,
    search: SearchQuery = None,
) -> OrganizationPage:
    organizations, total = await service.list_approved_organizations(
        db_session, limit=limit, offset=offset, city_id=city_id, search=search
    )
    ids = [organization.id for organization in organizations]
    counts = await projects_service.count_active_projects(db_session, ids)
    reputation = await reputation_service.organization_reputation(db_session, ids)
    return OrganizationPage(
        items=[
            OrganizationListItem.from_organization(
                organization,
                projects_count=counts.get(organization.id, 0),
                reputation=reputation[organization.id],
            )
            for organization in organizations
        ],
        total=total,
    )


@router.get("/me")
async def read_my_organization(membership: CurrentMembership) -> OrganizationProfile:
    return OrganizationProfile.from_membership(membership)


@router.patch("/me")
async def update_my_organization(
    data: OrganizationUpdate, db_session: DbSessionDep, membership: EditorMembership
) -> OrganizationProfile:
    await service.update_organization(db_session, membership, data)
    return OrganizationProfile.from_membership(membership)


@router.get("/me/projects")
async def list_my_organization_projects(
    db_session: DbSessionDep,
    membership: CurrentMembership,
    # Без статусу — усі: чернетки, опубліковані, завершені й скасовані
    status: ProjectStatusEnum | None = None,
    # Пошук за підрядком назви
    search: SearchQuery = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> ProjectPage:
    projects, total = await projects_service.list_organization_projects(
        db_session,
        membership.organization_id,
        status=status,
        search=search,
        limit=limit,
        offset=offset,
    )
    # Кабінет бачать лише учасники організації, тож точні час і місце показуємо (R-22)
    return ProjectPage(
        items=[ProjectListItem.for_viewer(project, show_details=True) for project in projects],
        total=total,
    )


@router.get("/me/join-requests", deprecated=True)
async def list_my_organization_join_requests(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    organization_id: OwnOrganizationId = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[OrganizationJoinRequestRead]:
    """Застарілий: лише заявки на розгляді, масивом. Лишається для вкладок, відкритих зі
    старим фронтендом до деплою; кабінет тепер читає /me/join-requests/page."""
    membership = await service.require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
    )
    join_requests, _, _ = await join_requests_service.list_organization_requests(
        db_session,
        membership.organization_id,
        status=OrganizationJoinRequestsFilter.pending,
        target=JoinRequestTargetEnum.organization,
        search=None,
        sort=JoinRequestsSort.oldest,
        limit=limit,
        offset=offset,
    )
    return [OrganizationJoinRequestRead.model_validate(request) for request in join_requests]


@router.get("/me/join-requests/page")
async def list_my_organization_join_requests_page(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    organization_id: OwnOrganizationId = None,
    # pending — черга на розгляд, processed — схвалені й відхилені, all — усі
    status: OrganizationJoinRequestsFilter = OrganizationJoinRequestsFilter.pending,
    # organization — заявки на вступ, project — на проєкти організації; без нього — обидва
    target: JoinRequestTargetEnum | None = None,
    # Пошук за ім'ям, прізвищем, нікнеймом волонтера чи текстом заявки
    search: SearchQuery = None,
    sort: JoinRequestsSort = JoinRequestsSort.oldest,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> OrganizationJoinRequestPage:
    membership = await service.require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
    )
    join_requests, total, counts = await join_requests_service.list_organization_requests(
        db_session,
        membership.organization_id,
        status=status,
        target=target,
        search=search,
        sort=sort,
        limit=limit,
        offset=offset,
    )
    return OrganizationJoinRequestPage(
        items=[OrganizationJoinRequestRead.model_validate(request) for request in join_requests],
        total=total,
        counts=counts,
    )


@router.get("/me/ignored-users", deprecated=True)
async def list_ignored_users(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    organization_id: OwnOrganizationId = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[IgnoredUserRead]:
    """Застарілий: масив без total і пошуку. Лишається для вкладок, відкритих зі старим
    фронтендом до деплою; фронтенд тепер читає /me/ignored-users/page."""
    membership = await service.require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
    )
    ignored, _ = await project_join_requests_service.list_ignored_users(
        db_session, membership.organization_id, limit=limit, offset=offset
    )
    return [IgnoredUserRead.model_validate(item) for item in ignored]


@router.get("/me/ignored-users/page")
async def list_ignored_users_page(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    organization_id: OwnOrganizationId = None,
    # Пошук за ім'ям, прізвищем чи нікнеймом
    search: SearchQuery = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> IgnoredUserPage:
    membership = await service.require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
    )
    ignored, total = await project_join_requests_service.list_ignored_users(
        db_session, membership.organization_id, limit=limit, offset=offset, search=search
    )
    return IgnoredUserPage(
        items=[IgnoredUserRead.model_validate(item) for item in ignored], total=total
    )


@router.delete("/me/ignored-users/{ignored_user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def unignore_user(
    ignored_user_id: Annotated[int, Path(gt=0, le=MAX_BIGINT)],
    db_session: DbSessionDep,
    membership: ReviewerMembership,
) -> None:
    await project_join_requests_service.unignore_user(
        db_session, membership.organization_id, ignored_user_id
    )


@router.get("/{organization_id}")
async def get_organization(
    organization_id: OrganizationId,
    db_session: DbSessionDep,
    user_id: OptionalUserId,
    projects_limit: Annotated[int, Query(ge=1, le=100)] = 20,
    projects_offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> OrganizationDetailRead:
    organization = await service.get_approved_organization(db_session, organization_id)
    projects, visible = await service.list_published_projects(
        db_session, organization_id, user_id, limit=projects_limit, offset=projects_offset
    )
    reputation = await reputation_service.organization_reputation(db_session, [organization.id])
    return OrganizationDetailRead(
        **OrganizationRead.model_validate(organization).model_dump(),
        **reputation[organization.id].model_dump(),
        projects=[
            ProjectListItem.for_viewer(project, show_details=project.id in visible)
            for project in projects
        ],
    )


@router.get("/{organization_id}/feedbacks")
async def list_organization_feedbacks(
    organization_id: OrganizationId,
    db_session: DbSessionDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> OrganizationFeedbackPage:
    (
        average_rating,
        total,
        distribution,
        items,
    ) = await reputation_service.list_organization_feedbacks(
        db_session, organization_id, limit=limit, offset=offset
    )
    return OrganizationFeedbackPage(
        average_rating=average_rating,
        total=total,
        rating_distribution=distribution,
        items=[OrganizationFeedbackItem.from_feedback(feedback) for feedback in items],
    )


@router.post("/{organization_id}/resubmit")
async def resubmit_organization(
    organization_id: OrganizationId, db_session: DbSessionDep, user_id: CurrentUserId
) -> OrganizationProfile:
    membership = await service.resubmit_organization(db_session, user_id, organization_id)
    return OrganizationProfile.from_membership(membership)


@router.delete("/{organization_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_organization(
    organization_id: OrganizationId, db_session: DbSessionDep, user_id: CurrentUserId
) -> None:
    await service.delete_organization(db_session, user_id, organization_id)


@router.post("/{organization_id}/join-requests", status_code=status.HTTP_201_CREATED)
async def create_join_request(
    organization_id: OrganizationId,
    data: JoinRequestCreate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> JoinRequestRead:
    join_request = await join_requests_service.create_join_request(
        db_session, user_id, organization_id, data
    )
    return JoinRequestRead.model_validate(join_request)


@router.get("/{organization_id}/my-request-status")
async def read_my_join_request_status(
    organization_id: OrganizationId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> JoinRequestRead:
    join_request = await join_requests_service.get_my_request(db_session, user_id, organization_id)
    return JoinRequestRead.model_validate(join_request)
