from typing import Annotated

from fastapi import APIRouter, Path, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUserId, end_session
from app.db import DbSessionDep
from app.models import User
from app.schemas.attendances import MyHoursRead
from app.schemas.feedbacks import VolunteerFeedbackItem, VolunteerFeedbackPage
from app.schemas.join_requests import (
    MyProjectJoinRequestRead,
    MyProjectRead,
    MyProjectsFilter,
)
from app.schemas.organizations import OrganizationMembership
from app.schemas.projects import SHOW_DETAILS
from app.schemas.users import (
    MAX_BIGINT,
    MAX_INT32,
    AccountDeletion,
    HoursBalance,
    UserProfileRead,
    UserUpdate,
    VolunteerCardRead,
)
from app.services.account import delete_account
from app.services.attendances import get_my_hours
from app.services.feedbacks import list_volunteer_feedbacks
from app.services.organizations import get_user_memberships
from app.services.project_join_requests import (
    get_confirmed_hours,
    list_my_project_requests,
    list_my_projects,
)
from app.services.users import get_profile, update_profile
from app.services.volunteers import get_volunteer_card

router = APIRouter()


async def _profile_response(db_session: AsyncSession, user: User) -> UserProfileRead:
    """Профіль з балансом годин і рівнем: години рахуються із записів участі (R-26)."""
    hours = (await get_confirmed_hours(db_session, [user.id]))[user.id]
    return UserProfileRead.from_user(user, hours)


@router.get("/me")
async def read_my_profile(db_session: DbSessionDep, user_id: CurrentUserId) -> UserProfileRead:
    return await _profile_response(db_session, await get_profile(db_session, user_id))


@router.patch("/me")
async def update_my_profile(
    data: UserUpdate, db_session: DbSessionDep, user_id: CurrentUserId
) -> UserProfileRead:
    return await _profile_response(db_session, await update_profile(db_session, user_id, data))


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_account(
    data: AccountDeletion, response: Response, db_session: DbSessionDep, user_id: CurrentUserId
) -> None:
    """Видалення акаунта з підтвердженням поштою; сесія завершується в тій самій відповіді."""
    await delete_account(db_session, user_id, data.email)
    end_session(response)


@router.get("/me/organizations")
async def read_my_organizations(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 100,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[OrganizationMembership]:
    memberships = await get_user_memberships(db_session, user_id, limit=limit, offset=offset)
    return [OrganizationMembership.from_membership(m) for m in memberships]


@router.get("/me/hours")
async def read_my_hours(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> MyHoursRead:
    hours, total, attendances = await get_my_hours(db_session, user_id, limit=limit, offset=offset)
    return MyHoursRead.model_validate(
        {**HoursBalance.from_hours(hours).model_dump(), "total": total, "items": attendances},
        from_attributes=True,
    )


@router.get("/me/projects")
async def read_my_projects(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    which: Annotated[MyProjectsFilter, Query(alias="status")],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[MyProjectRead]:
    rows = await list_my_projects(db_session, user_id, which, limit=limit, offset=offset)
    # Усі проєкти тут — ті, де волонтер підтверджений учасник, тож точний час він бачить (R-22)
    return [
        MyProjectRead.model_validate(
            {"project": project, "hours": hours}, context={SHOW_DETAILS: True}
        )
        for project, hours in rows
    ]


@router.get("/me/project-requests")
async def read_my_project_requests(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> list[MyProjectJoinRequestRead]:
    requests = await list_my_project_requests(db_session, user_id, limit=limit, offset=offset)
    return [
        MyProjectJoinRequestRead.from_request(request, cancel, show_details=show_details)
        for request, show_details, cancel in requests
    ]


# Оголошено після /me*, щоб динамічний параметр не перехоплював статичні маршрути
@router.get("/{target_user_id}/card")
async def read_volunteer_card(
    target_user_id: Annotated[int, Path(gt=0, le=MAX_BIGINT)],
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> VolunteerCardRead:
    return await get_volunteer_card(db_session, user_id, target_user_id)


@router.get("/{target_user_id}/feedbacks")
async def list_user_feedbacks(
    target_user_id: Annotated[int, Path(gt=0, le=MAX_BIGINT)],
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> VolunteerFeedbackPage:
    average_rating, total, items = await list_volunteer_feedbacks(
        db_session, user_id, target_user_id, limit=limit, offset=offset
    )
    return VolunteerFeedbackPage(
        average_rating=average_rating,
        total=total,
        items=[VolunteerFeedbackItem.from_feedback(feedback) for feedback in items],
    )
