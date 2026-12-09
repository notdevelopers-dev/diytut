"""Підбір свайпами (app/services/matching.py) і запрошення на проєкти.

- /feed* і /invitations* — волонтер: стрічка проєктів, пропуски, відповіді на запрошення;
- /organizations/{id}/applicants і /projects/{id}/* — організація: колода заявок, стрічка
  волонтерів для проєкту, пропуски й запрошення.
"""

from typing import Annotated

from fastapi import APIRouter, Path, Query, status

from app.auth import CurrentUserId
from app.db import DbSessionDep
from app.schemas.matching import (
    ApplicantDeckItem,
    ApplicantDeckPage,
    InvitationAcceptRead,
    InvitationCreate,
    InvitationRead,
    MatchFeedPage,
    MatchProjectRead,
    MyInvitationPage,
    MyInvitationRead,
    SentInvitationPage,
    SentInvitationRead,
    VolunteerDeckPage,
)
from app.schemas.users import MAX_BIGINT, MAX_INT32
from app.services import invitations as invitations_service
from app.services import matching as service

# Карток за раз: стрічка довантажує наступні, коли поточні закінчуються
MAX_DECK_SIZE = 20

router = APIRouter()

IdPath = Annotated[int, Path(gt=0, le=MAX_BIGINT)]
DeckLimit = Annotated[int, Query(ge=1, le=MAX_DECK_SIZE)]


@router.get("/feed")
async def read_project_feed(
    db_session: DbSessionDep, user_id: CurrentUserId, limit: DeckLimit = 10
) -> MatchFeedPage:
    projects, accepted, total = await service.list_project_feed(db_session, user_id, limit=limit)
    # Проєктів, де волонтер учасник організації чи має схвалену заявку, у стрічці немає:
    # точний час і місце він не бачить (R-22)
    return MatchFeedPage(
        items=[
            MatchProjectRead.from_project(project, accepted[project.id], show_details=False)
            for project in projects
        ],
        total=total,
    )


@router.post("/feed/{project_id}/skip", status_code=status.HTTP_204_NO_CONTENT)
async def skip_project(
    project_id: IdPath, db_session: DbSessionDep, user_id: CurrentUserId
) -> None:
    await service.skip_project(db_session, user_id, project_id)


@router.delete("/feed/skips", status_code=status.HTTP_204_NO_CONTENT)
async def reset_project_skips(db_session: DbSessionDep, user_id: CurrentUserId) -> None:
    await service.reset_project_skips(db_session, user_id)


@router.get("/invitations")
async def read_my_invitations(
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    # true — лише ті, на які ще можна відповісти
    pending: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> MyInvitationPage:
    rows, total = await invitations_service.list_my_invitations(
        db_session, user_id, pending=pending, limit=limit, offset=offset
    )
    return MyInvitationPage(
        items=[
            MyInvitationRead.from_invitation(
                invitation, accepted, show_details=show_details, can_respond=can_respond
            )
            for invitation, accepted, show_details, can_respond in rows
        ],
        total=total,
    )


@router.post("/invitations/{invitation_id}/accept")
async def accept_invitation(
    invitation_id: IdPath, db_session: DbSessionDep, user_id: CurrentUserId
) -> InvitationAcceptRead:
    invitation, join_request = await invitations_service.accept_invitation(
        db_session, user_id, invitation_id
    )
    return InvitationAcceptRead.from_result(invitation, join_request)


@router.post("/invitations/{invitation_id}/decline")
async def decline_invitation(
    invitation_id: IdPath, db_session: DbSessionDep, user_id: CurrentUserId
) -> InvitationRead:
    invitation = await invitations_service.decline_invitation(db_session, user_id, invitation_id)
    return InvitationRead.model_validate(invitation)


@router.get("/organizations/{organization_id}/applicants")
async def read_applicant_deck(
    organization_id: IdPath,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    # Лише заявки на цей проєкт організації
    project_id: Annotated[int | None, Query(gt=0, le=MAX_BIGINT)] = None,
    # Курсор: заявки, що в порядку колоди йдуть після цієї
    after_id: Annotated[int | None, Query(gt=0, le=MAX_BIGINT)] = None,
    limit: DeckLimit = 10,
) -> ApplicantDeckPage:
    requests, cards, accepted, total = await service.list_applicant_deck(
        db_session,
        user_id,
        organization_id,
        project_id=project_id,
        after_id=after_id,
        limit=limit,
    )
    return ApplicantDeckPage(
        items=[
            ApplicantDeckItem.from_request(
                request, cards[request.user_id], accepted.get(request.project_id)
            )
            for request in requests
        ],
        total=total,
    )


@router.get("/projects/{project_id}/volunteers")
async def read_volunteer_deck(
    project_id: IdPath, db_session: DbSessionDep, user_id: CurrentUserId, limit: DeckLimit = 10
) -> VolunteerDeckPage:
    cards, total = await service.list_volunteer_deck(db_session, user_id, project_id, limit=limit)
    return VolunteerDeckPage(items=cards, total=total)


@router.post(
    "/projects/{project_id}/volunteers/{volunteer_id}/skip",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def skip_volunteer(
    project_id: IdPath, volunteer_id: IdPath, db_session: DbSessionDep, user_id: CurrentUserId
) -> None:
    await service.skip_volunteer(db_session, user_id, project_id, volunteer_id)


@router.delete("/projects/{project_id}/volunteer-skips", status_code=status.HTTP_204_NO_CONTENT)
async def reset_volunteer_skips(
    project_id: IdPath, db_session: DbSessionDep, user_id: CurrentUserId
) -> None:
    await service.reset_volunteer_skips(db_session, user_id, project_id)


@router.get("/projects/{project_id}/invitations")
async def read_sent_invitations(
    project_id: IdPath,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=MAX_INT32)] = 0,
) -> SentInvitationPage:
    invitations, cards, total = await invitations_service.list_sent_invitations(
        db_session, user_id, project_id, limit=limit, offset=offset
    )
    return SentInvitationPage(
        items=[
            SentInvitationRead.from_invitation(invitation, cards[invitation.user_id])
            for invitation in invitations
        ],
        total=total,
    )


@router.post("/projects/{project_id}/invitations", status_code=status.HTTP_201_CREATED)
async def create_invitation(
    project_id: IdPath, data: InvitationCreate, db_session: DbSessionDep, user_id: CurrentUserId
) -> InvitationRead:
    invitation = await invitations_service.create_invitation(db_session, user_id, project_id, data)
    return InvitationRead.model_validate(invitation)
