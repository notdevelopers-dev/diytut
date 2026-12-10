from typing import Annotated

from fastapi import APIRouter, File, Path, Query, UploadFile, status
from pydantic import AfterValidator, Field, StringConstraints

from app.auth import CurrentUserId, OptionalUserId
from app.db import DbSessionDep, SearchQuery, reject_nul
from app.models import JoinRequestStatusEnum, ProjectCategoryEnum
from app.models.experience import ExperienceLevelEnum
from app.schemas.attendances import (
    AttendanceBatchCreate,
    AttendanceRead,
    AttendanceUpdate,
    ProjectParticipantAttendanceRead,
)
from app.schemas.feedbacks import ProjectFeedbackItem, ProjectFeedbackPage
from app.schemas.join_requests import (
    JoinRequestCreate,
    JoinRequestRead,
    ProjectJoinRequestPage,
    ProjectJoinRequestRead,
    ProjectJoinRequestStatusRead,
    ProjectParticipantPage,
    ProjectParticipantRead,
)
from app.schemas.projects import (
    CancelProject,
    CatalogProjectItem,
    CatalogProjectPage,
    ProjectCreate,
    ProjectRead,
    ProjectUpdate,
    TagSuggestion,
    UtcDatetime,
)
from app.schemas.users import MAX_BIGINT, MAX_INT32
from app.services import attendances as attendances_service
from app.services import feedbacks as feedbacks_service
from app.services import project_join_requests as join_requests_service
from app.services import project_photos as photos_service
from app.services import projects as service

# Більше карток на сторінці не буває: каталог віддає до 100 проєктів за раз
MAX_STATUS_PROJECTS = 100
# Більше хештегів у фільтрі каталогу не потрібно, а довгий список лише навантажує запит
MAX_TAG_FILTERS = 20
MAX_TAG_FILTER_LENGTH = 100
# Підказок хештегів за раз: випадний список під полем не довший
MAX_TAG_SUGGESTIONS = 20

router = APIRouter()


@router.get("")
async def list_projects(
    db_session: DbSessionDep,
    user_id: OptionalUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
    search: SearchQuery = None,
    city_id: Annotated[int | None, Query(gt=0, le=MAX_INT32)] = None,
    # ?categories=ecology&categories=idp: проєкти з будь-якою з переданих сфер (R-14);
    # невідома сфера — 422. Ліміт — кількість сфер, тож повтори не пройдуть понад нього
    categories: Annotated[
        list[ProjectCategoryEnum] | None, Query(max_length=len(ProjectCategoryEnum))
    ] = None,
    # ?tags=толока&tags=дніпро: проєкти з будь-яким із переданих хештегів
    tags: Annotated[
        list[
            Annotated[
                str,
                StringConstraints(max_length=MAX_TAG_FILTER_LENGTH),
                AfterValidator(reject_nul),
            ]
        ]
        | None,
        Query(max_length=MAX_TAG_FILTERS),
    ] = None,
    # Проміжок дат і часу (ISO 8601; без поясу — UTC): події, що відбуваються в ньому
    # хоча б частково
    date_from: Annotated[UtcDatetime | None, Query()] = None,
    date_to: Annotated[UtcDatetime | None, Query()] = None,
    # true — лише 18+, false — лише відкриті для неповнолітніх
    is_adult_only: Annotated[bool | None, Query()] = None,
    # Проєкти, доступні волонтеру цього рівня: вимога рівня не вища за нього
    experience_level: Annotated[ExperienceLevelEnum | None, Query()] = None,
) -> CatalogProjectPage:
    projects, total, visible = await service.list_active_projects(
        db_session,
        user_id,
        limit=limit,
        offset=offset,
        search=search,
        city_id=city_id,
        categories=categories,
        tags=tags,
        date_from=date_from,
        date_to=date_to,
        is_adult_only=is_adult_only,
        experience_level=experience_level,
    )
    return CatalogProjectPage(
        items=[
            CatalogProjectItem.for_viewer(project, show_details=project.id in visible)
            for project in projects
        ],
        total=total,
    )


# Оголошено до /{project_id}: інакше шлях сприймався б як id проєкту
@router.get("/tags")
async def suggest_tags(
    db_session: DbSessionDep,
    # Початок хештегу; «#», регістр і варіанти апострофа не важливі. Порожній —
    # найпопулярніші хештеги
    q: Annotated[str, Query(max_length=MAX_TAG_FILTER_LENGTH), AfterValidator(reject_nul)] = "",
    limit: Annotated[int, Query(ge=1, le=MAX_TAG_SUGGESTIONS)] = 10,
) -> list[TagSuggestion]:
    suggestions = await service.suggest_tags(db_session, q, limit=limit)
    return [TagSuggestion(tag=tag, projects_count=count) for tag, count in suggestions]


ProjectId = Annotated[int, Path(gt=0, le=MAX_BIGINT)]


# Оголошено до /{project_id}: інакше шлях сприймався б як id проєкту
@router.get("/my-request-statuses")
async def read_my_request_statuses(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    # ?project_id=1&project_id=2: стани для всіх карток сторінки одним запитом;
    # проєкти без заявок у відповіді відсутні
    project_id: Annotated[
        list[Annotated[int, Field(gt=0, le=MAX_BIGINT)]],
        Query(min_length=1, max_length=MAX_STATUS_PROJECTS),
    ],
) -> list[ProjectJoinRequestStatusRead]:
    statuses = await join_requests_service.get_my_request_statuses(db_session, user_id, project_id)
    return [ProjectJoinRequestStatusRead.from_status(*item) for item in statuses]


@router.get("/{project_id}")
async def get_project(
    project_id: ProjectId, db_session: DbSessionDep, user_id: OptionalUserId
) -> ProjectRead:
    project, accepted_count, show_details = await service.read_project(
        db_session, project_id, user_id
    )
    return ProjectRead.from_project(project, accepted_count, show_details=show_details)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_project(
    data: ProjectCreate, db_session: DbSessionDep, user_id: CurrentUserId
) -> ProjectRead:
    project, accepted_count = await service.create_project(db_session, user_id, data)
    # Створює проєкт учасник його організації: точні час і місце йому видно
    return ProjectRead.from_project(project, accepted_count, show_details=True)


@router.patch("/{project_id}")
async def update_project(
    project_id: ProjectId, data: ProjectUpdate, db_session: DbSessionDep, user_id: CurrentUserId
) -> ProjectRead:
    project, accepted_count = await service.update_project(db_session, user_id, project_id, data)
    return ProjectRead.from_project(project, accepted_count, show_details=True)


@router.post("/{project_id}/publish")
async def publish_project(
    project_id: ProjectId, db_session: DbSessionDep, user_id: CurrentUserId
) -> ProjectRead:
    project, accepted_count = await service.publish_project(db_session, user_id, project_id)
    return ProjectRead.from_project(project, accepted_count, show_details=True)


@router.post("/{project_id}/cancel")
async def cancel_project(
    project_id: ProjectId, data: CancelProject, db_session: DbSessionDep, user_id: CurrentUserId
) -> ProjectRead:
    project, accepted_count = await service.cancel_project(
        db_session, user_id, project_id, data.reason
    )
    return ProjectRead.from_project(project, accepted_count, show_details=True)


@router.post("/{project_id}/complete")
async def complete_project(
    project_id: ProjectId, db_session: DbSessionDep, user_id: CurrentUserId
) -> ProjectRead:
    project, accepted_count = await service.complete_project(db_session, user_id, project_id)
    return ProjectRead.from_project(project, accepted_count, show_details=True)


@router.get("/{project_id}/participants")
async def list_participants(
    project_id: ProjectId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> ProjectParticipantPage:
    join_requests, total, hours = await join_requests_service.list_participants(
        db_session, user_id, project_id, limit=limit, offset=offset
    )
    return ProjectParticipantPage(
        items=[
            ProjectParticipantRead.from_request(request, hours[request.user_id])
            for request in join_requests
        ],
        total=total,
    )


@router.post("/{project_id}/photo")
async def upload_project_photo(
    project_id: ProjectId,
    file: Annotated[UploadFile, File(description="JPEG, PNG або WebP до 10 МБ")],
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> ProjectRead:
    project, accepted_count = await photos_service.set_project_photo(
        db_session, user_id, project_id, file
    )
    return ProjectRead.from_project(project, accepted_count, show_details=True)


@router.delete("/{project_id}/photo")
async def delete_project_photo(
    project_id: ProjectId, db_session: DbSessionDep, user_id: CurrentUserId
) -> ProjectRead:
    project, accepted_count = await photos_service.delete_project_photo(
        db_session, user_id, project_id
    )
    return ProjectRead.from_project(project, accepted_count, show_details=True)


@router.post("/{project_id}/join-requests", status_code=status.HTTP_201_CREATED)
async def create_join_request(
    project_id: ProjectId,
    data: JoinRequestCreate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> JoinRequestRead:
    join_request = await join_requests_service.create_project_join_request(
        db_session, user_id, project_id, data
    )
    return JoinRequestRead.model_validate(join_request)


@router.get("/{project_id}/join-requests", deprecated=True)
async def list_join_requests(
    project_id: ProjectId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    # За замовчуванням — черга на розгляд; accepted — склад учасників
    status: JoinRequestStatusEnum = JoinRequestStatusEnum.pending,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[ProjectJoinRequestRead]:
    """Застарілий: масив без total, лічильників і пошуку. Лишається для вкладок, відкритих
    зі старим фронтендом до деплою; фронтенд тепер читає /join-requests/page."""
    join_requests, hours = await join_requests_service.list_project_requests(
        db_session, user_id, project_id, status=status, limit=limit, offset=offset
    )
    return [
        ProjectJoinRequestRead.from_request(request, hours[request.user_id])
        for request in join_requests
    ]


@router.get("/{project_id}/join-requests/page")
async def list_join_requests_page(
    project_id: ProjectId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    status: JoinRequestStatusEnum = JoinRequestStatusEnum.pending,
    # Пошук за ім'ям, прізвищем, нікнеймом волонтера чи текстом заявки
    search: SearchQuery = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> ProjectJoinRequestPage:
    join_requests, total, counts, hours = await join_requests_service.list_project_requests_page(
        db_session,
        user_id,
        project_id,
        status=status,
        search=search,
        limit=limit,
        offset=offset,
    )
    return ProjectJoinRequestPage(
        items=[
            ProjectJoinRequestRead.from_request(request, hours[request.user_id])
            for request in join_requests
        ],
        total=total,
        counts=counts,
    )


@router.get("/{project_id}/my-request-status")
async def read_my_join_request(
    project_id: ProjectId, db_session: DbSessionDep, user_id: CurrentUserId
) -> ProjectJoinRequestStatusRead:
    status = await join_requests_service.get_my_request_status(db_session, user_id, project_id)
    return ProjectJoinRequestStatusRead.from_status(*status)


@router.delete("/{project_id}/my-request")
async def cancel_my_join_request(
    project_id: ProjectId, db_session: DbSessionDep, user_id: CurrentUserId
) -> JoinRequestRead:
    join_request = await join_requests_service.cancel_my_project_request(
        db_session, user_id, project_id
    )
    return JoinRequestRead.model_validate(join_request)


@router.get("/{project_id}/attendances")
async def list_attendances(
    project_id: ProjectId,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[ProjectParticipantAttendanceRead]:
    rows = await attendances_service.list_project_attendances(
        db_session, user_id, project_id, limit=limit, offset=offset
    )
    return [ProjectParticipantAttendanceRead.from_rows(*row) for row in rows]


@router.post("/{project_id}/attendances", status_code=status.HTTP_201_CREATED)
async def confirm_attendances(
    project_id: ProjectId,
    data: AttendanceBatchCreate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> list[AttendanceRead]:
    attendances = await attendances_service.confirm_attendances(
        db_session, user_id, project_id, data
    )
    return [AttendanceRead.model_validate(attendance) for attendance in attendances]


# Не user_id: так названо поточного користувача в CurrentUserId
@router.patch("/{project_id}/attendances/{volunteer_id}")
async def update_attendance(
    project_id: ProjectId,
    volunteer_id: Annotated[int, Path(gt=0, le=MAX_BIGINT)],
    data: AttendanceUpdate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> AttendanceRead:
    attendance = await attendances_service.update_attendance(
        db_session, user_id, project_id, volunteer_id, data
    )
    return AttendanceRead.model_validate(attendance)


@router.get("/{project_id}/feedbacks")
async def list_project_feedbacks(
    project_id: ProjectId,
    db_session: DbSessionDep,
    user_id: OptionalUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> ProjectFeedbackPage:
    average_rating, total, items = await feedbacks_service.list_project_feedbacks(
        db_session, project_id, user_id, limit=limit, offset=offset
    )
    return ProjectFeedbackPage(
        average_rating=average_rating,
        total=total,
        items=[ProjectFeedbackItem.model_validate(feedback) for feedback in items],
    )
