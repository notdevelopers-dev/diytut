"""Завершення, скасування проєкту та його учасники (задача 403, R-12, R-24)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import auth
from app.models import (
    Attendance,
    City,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from tests.conftest import org_member

REASON = "Штормове попередження"


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def cancel(client: TestClient, project_id: int, reason: str = REASON):
    return client.post(f"/api/projects/{project_id}/cancel", json={"reason": reason})


def complete(client: TestClient, project_id: int):
    return client.post(f"/api/projects/{project_id}/complete")


@pytest.fixture
def city_id(db) -> int:
    async def create(session) -> int:
        city = City(name="Львів", region="Львівська")
        session.add(city)
        await session.flush()
        return city.id

    return db(create)


@pytest.fixture
def make_user(db, city_id: int):
    counter = iter(range(1, 100))

    def make() -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"lifecycle-{n}",
                email=f"lifecycle{n}@example.com",
                first_name="Олена",
                last_name=f"Коваленко{n}",
                phone="+380671234567",
                birth_date=date(1995, 5, 10),
                city_id=city_id,
            )
            session.add(user)
            await session.flush()
            return user.id

        return db(create)

    return make


@pytest.fixture
def make_org(db, city_id: int, make_user):
    def make(status: OrgStatusEnum = OrgStatusEnum.approved) -> dict[str, int]:
        people = {"owner": make_user(), "admin": make_user(), "member": make_user()}

        async def create(session) -> int:
            org = Organization(
                name="Толока",
                email="toloka@example.com",
                phone="+380671234567",
                city_id=city_id,
                status=status,
                created_by=people["owner"],
            )
            for key, user_id in people.items():
                org.members.append(org_member(org, user_id, OrgMemberRoleEnum(key)))
            session.add(org)
            await session.flush()
            return org.id

        return people | {"id": db(create)}

    return make


@pytest.fixture
def org(make_org) -> dict[str, int]:
    return make_org()


@pytest.fixture
def make_project(db):
    def make(
        organization_id: int,
        status: ProjectStatusEnum = ProjectStatusEnum.published,
        # Зсув початку від поточного моменту; подія триває 3 години
        starts_in: timedelta = timedelta(days=10),
    ) -> int:
        start = datetime.now(UTC) + starts_in

        async def create(session) -> int:
            project = Project(
                organization_id=organization_id,
                title="Прибирання парку",
                description="Збираємо сміття",
                starts_at=start,
                ends_at=start + timedelta(hours=3),
                is_online=True,
                capacity=10,
                volunteer_hours=Decimal("2.0"),
                status=status,
                published_at=None if status == ProjectStatusEnum.draft else datetime.now(UTC),
            )
            session.add(project)
            await session.flush()
            return project.id

        return db(create)

    return make


@pytest.fixture
def apply(db, make_user):
    """Новий волонтер із заявкою на проєкт у заданому статусі."""

    def make(
        organization_id: int,
        project_id: int,
        status: JoinRequestStatusEnum = JoinRequestStatusEnum.accepted,
    ) -> tuple[int, int]:
        user_id = make_user()

        async def create(session) -> int:
            request = JoinRequest(
                user_id=user_id,
                organization_id=organization_id,
                project_id=project_id,
                target=JoinRequestTargetEnum.project,
                status=status,
            )
            session.add(request)
            await session.flush()
            return request.id

        return user_id, db(create)

    return make


def load(db, model, object_id: int):
    async def get(session):
        return await session.get(model, object_id, populate_existing=True)

    return db(get)


def notifications(db, type_: NotificationTypeEnum) -> list[Notification]:
    async def get(session):
        return list(await session.scalars(select(Notification).where(Notification.type == type_)))

    return db(get)


# --- Скасування ---


@pytest.mark.parametrize("actor", ["owner", "admin"])
def test_cancel_saves_reason(client, db, org, make_project, actor) -> None:
    project_id = make_project(org["id"])
    sign_in(client, org[actor])

    response = cancel(client, project_id, f"  {REASON}  ")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "cancelled"
    assert body["cancel_reason"] == REASON
    assert body["cancelled_at"] is not None
    assert load(db, Project, project_id).status == ProjectStatusEnum.cancelled


def test_cancel_closes_pending_and_notifies_pending_and_accepted(
    client, db, org, make_project, apply
) -> None:
    project_id = make_project(org["id"])
    accepted_user, accepted = apply(org["id"], project_id)
    pending_user, pending = apply(org["id"], project_id, JoinRequestStatusEnum.pending)
    _, rejected = apply(org["id"], project_id, JoinRequestStatusEnum.rejected)
    _, withdrawn = apply(org["id"], project_id, JoinRequestStatusEnum.cancelled)
    sign_in(client, org["owner"])

    response = cancel(client, project_id)

    assert response.json()["accepted_count"] == 1
    statuses = [
        load(db, JoinRequest, request_id).status
        for request_id in (accepted, pending, rejected, withdrawn)
    ]
    assert statuses == ["accepted", "cancelled", "rejected", "cancelled"]
    sent = notifications(db, NotificationTypeEnum.project_cancelled)
    assert sorted(n.user_id for n in sent) == sorted([accepted_user, pending_user])
    assert sent[0].message.endswith(f"Причина: {REASON}")
    # Волонтерам — особисто, не в кабінет організації
    assert all(n.audience_organization_id is None for n in sent)
    assert sent[0].payload == {
        "organization_id": org["id"],
        "project_id": project_id,
        "reason": REASON,
    }


@pytest.mark.parametrize(
    "body", [None, {}, {"reason": ""}, {"reason": "   "}, {"reason": "а" * 2001}]
)
def test_cancel_requires_reason(client, db, org, make_project, body) -> None:
    project_id = make_project(org["id"])
    sign_in(client, org["owner"])

    response = client.post(f"/api/projects/{project_id}/cancel", json=body)

    assert response.status_code == 422
    assert load(db, Project, project_id).status == ProjectStatusEnum.published


def test_cancel_during_event(client, org, make_project) -> None:
    project_id = make_project(org["id"], starts_in=timedelta(hours=-1))
    sign_in(client, org["owner"])

    assert cancel(client, project_id).status_code == 200


@pytest.mark.parametrize(
    ("status", "starts_in"),
    [
        (ProjectStatusEnum.draft, timedelta(days=1)),
        (ProjectStatusEnum.completed, timedelta(days=-1)),
        (ProjectStatusEnum.cancelled, timedelta(days=1)),
        # Подія скінчилася: проєкт уже завершений, хоч у БД ще published
        (ProjectStatusEnum.published, timedelta(days=-1)),
    ],
)
def test_cancel_wrong_state_409(client, org, make_project, status, starts_in) -> None:
    project_id = make_project(org["id"], status, starts_in)
    sign_in(client, org["owner"])

    response = cancel(client, project_id)

    assert response.status_code == 409
    assert "can be cancelled" in response.json()["detail"]


@pytest.mark.parametrize("action", ["cancel", "complete"])
def test_lifecycle_permissions(client, db, org, make_org, make_project, action) -> None:
    project_id = make_project(org["id"], starts_in=timedelta(hours=-1))
    outsider = make_org()["owner"]
    call = cancel if action == "cancel" else complete

    assert call(client, project_id).status_code == 401
    sign_in(client, org["member"])
    response = call(client, project_id)
    assert response.status_code == 403
    assert "owner or admin" in response.json()["detail"]
    sign_in(client, outsider)
    assert call(client, project_id).status_code == 404
    assert load(db, Project, project_id).status == ProjectStatusEnum.published


@pytest.mark.parametrize("action", [cancel, complete])
def test_lifecycle_blocked_organization_403(client, make_org, make_project, action) -> None:
    blocked = make_org(OrgStatusEnum.blocked)
    project_id = make_project(blocked["id"], starts_in=timedelta(hours=-1))
    sign_in(client, blocked["owner"])

    assert action(client, project_id).status_code == 403


@pytest.mark.parametrize("action", [cancel, complete])
def test_lifecycle_hidden_project_409(client, org, make_project, action) -> None:
    project_id = make_project(org["id"], ProjectStatusEnum.hidden, timedelta(hours=-1))
    sign_in(client, org["owner"])

    response = action(client, project_id)

    assert response.status_code == 409
    assert response.json()["detail"] == "Project is hidden by a platform administrator"


def test_cancelled_project_accepts_no_applications(
    client, db, org, make_project, apply, make_user
) -> None:
    project_id = make_project(org["id"])
    _, pending = apply(org["id"], project_id, JoinRequestStatusEnum.pending)
    sign_in(client, org["owner"])
    cancel(client, project_id)

    for decision in ("accepted", "rejected"):
        response = client.patch(f"/api/join-requests/{pending}", json={"status": decision})
        assert response.status_code == 409
        assert response.json()["detail"] == "Project has been cancelled"
    sign_in(client, make_user())
    assert client.post(f"/api/projects/{project_id}/join-requests", json={}).status_code == 404


def test_volunteer_cannot_withdraw_from_cancelled_project(
    client, db, org, make_project, apply
) -> None:
    project_id = make_project(org["id"])
    volunteer, request_id = apply(org["id"], project_id)
    sign_in(client, org["owner"])
    cancel(client, project_id)
    sign_in(client, volunteer)

    response = client.delete(f"/api/projects/{project_id}/my-request")

    assert response.status_code == 409
    assert load(db, JoinRequest, request_id).status == JoinRequestStatusEnum.accepted


@pytest.mark.parametrize(
    ("request_status", "sees_details"),
    [
        (JoinRequestStatusEnum.accepted, True),
        (JoinRequestStatusEnum.pending, False),
        (JoinRequestStatusEnum.rejected, False),
    ],
)
def test_cancelled_project_visible_to_applicants(
    client, org, make_project, apply, make_user, request_status, sees_details
) -> None:
    project_id = make_project(org["id"])
    volunteer, _ = apply(org["id"], project_id, request_status)
    sign_in(client, org["owner"])
    cancel(client, project_id)

    sign_in(client, volunteer)
    response = client.get(f"/api/projects/{project_id}")
    assert response.status_code == 200
    assert response.json()["cancel_reason"] == REASON
    assert response.json()["details_hidden"] is not sees_details
    mine = client.get("/api/users/me/project-requests").json()
    assert mine[0]["project"]["status"] == "cancelled"

    sign_in(client, make_user())
    assert client.get(f"/api/projects/{project_id}").status_code == 404
    client.cookies.clear()
    assert client.get(f"/api/projects/{project_id}").status_code == 404


def test_cancelled_project_of_blocked_organization_hidden_from_applicant(
    client, make_org, make_project, apply
) -> None:
    blocked = make_org(OrgStatusEnum.blocked)
    project_id = make_project(blocked["id"], ProjectStatusEnum.cancelled)
    volunteer, _ = apply(blocked["id"], project_id)
    sign_in(client, volunteer)

    assert client.get(f"/api/projects/{project_id}").status_code == 404


# --- Завершення організатором ---


def test_complete_after_start(client, db, org, make_project, apply) -> None:
    project_id = make_project(org["id"], starts_in=timedelta(hours=-1))
    volunteer, _ = apply(org["id"], project_id)
    sign_in(client, org["admin"])

    response = complete(client, project_id)

    assert response.status_code == 200
    assert response.json()["status"] == "completed"
    assert load(db, Project, project_id).status == ProjectStatusEnum.completed
    # Після завершення, ще до ends_at, уже можна нараховувати години
    credited = client.post(
        f"/api/projects/{project_id}/attendances", json={"entries": [{"user_id": volunteer}]}
    )
    assert credited.status_code == 201


def test_complete_before_start_409(client, org, make_project) -> None:
    project_id = make_project(org["id"])
    sign_in(client, org["owner"])

    response = complete(client, project_id)

    assert response.status_code == 409
    assert response.json()["detail"] == "Project can be completed only after it has started"


@pytest.mark.parametrize(
    ("status", "starts_in"),
    [
        (ProjectStatusEnum.draft, timedelta(days=-1)),
        (ProjectStatusEnum.completed, timedelta(days=-1)),
        (ProjectStatusEnum.cancelled, timedelta(hours=-1)),
        (ProjectStatusEnum.published, timedelta(days=-1)),
    ],
)
def test_complete_wrong_state_409(client, org, make_project, status, starts_in) -> None:
    project_id = make_project(org["id"], status, starts_in)
    sign_in(client, org["owner"])

    response = complete(client, project_id)

    assert response.status_code == 409
    assert "can be completed" in response.json()["detail"]


# --- Завершення за часом ---


def test_ended_project_is_completed_without_changing_row(
    client, db, org, make_project, apply
) -> None:
    ended = make_project(org["id"], starts_in=timedelta(days=-1))
    running = make_project(org["id"], starts_in=timedelta(hours=-1))
    volunteer, _ = apply(org["id"], ended)

    assert client.get(f"/api/projects/{ended}").json()["status"] == "completed"
    assert client.get(f"/api/projects/{running}").json()["status"] == "published"
    public = client.get(f"/api/organizations/{org['id']}").json()["projects"]
    assert [project["id"] for project in public] == [running]
    sign_in(client, volunteer)
    mine = client.get("/api/users/me/project-requests").json()
    assert mine[0]["project"]["status"] == "completed"
    sign_in(client, org["owner"])
    for status, expected in (("completed", ended), ("published", running)):
        page = client.get(f"/api/organizations/me/projects?status={status}").json()
        assert page["total"] == 1
        assert [(p["id"], p["status"]) for p in page["items"]] == [(expected, status)]
    assert load(db, Project, ended).status == ProjectStatusEnum.published


def test_ended_project_is_not_editable(client, org, make_project) -> None:
    project_id = make_project(org["id"], starts_in=timedelta(days=-1))
    sign_in(client, org["owner"])

    response = client.patch(f"/api/projects/{project_id}", json={"title": "Нова назва"})

    assert response.status_code == 409
    assert response.json()["detail"] == "Completed or cancelled project cannot be edited"
    assert client.delete(f"/api/projects/{project_id}/photo").status_code == 409


# --- Учасники ---


def test_participants_lists_accepted_without_contacts(client, db, org, make_project, apply) -> None:
    project_id = make_project(org["id"])
    first, _ = apply(org["id"], project_id)
    second, _ = apply(org["id"], project_id)
    apply(org["id"], project_id, JoinRequestStatusEnum.pending)
    other = make_project(org["id"], ProjectStatusEnum.completed, timedelta(days=-5))

    async def credit(session) -> None:
        session.add(Attendance(project_id=other, user_id=first, hours=Decimal("60")))

    db(credit)
    sign_in(client, org["admin"])

    response = client.get(f"/api/projects/{project_id}/participants?limit=1")

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 2
    user = body["items"][0]["user"]
    assert user["id"] == first
    assert user["confirmed_hours"] == "60.00"
    assert user["experience_level"] == "interested"
    assert not {"email", "phone", "birth_date"} & user.keys()
    next_page = client.get(f"/api/projects/{project_id}/participants?limit=1&offset=1").json()
    assert next_page["items"][0]["user"]["id"] == second


def test_participants_stay_after_cancellation(client, org, make_project, apply) -> None:
    project_id = make_project(org["id"])
    apply(org["id"], project_id)
    sign_in(client, org["owner"])
    cancel(client, project_id)

    assert client.get(f"/api/projects/{project_id}/participants").json()["total"] == 1


def test_participants_permissions(client, org, make_org, make_project, apply) -> None:
    project_id = make_project(org["id"])
    participant, _ = apply(org["id"], project_id)
    url = f"/api/projects/{project_id}/participants"
    outsider = make_org()["owner"]

    assert client.get(url).status_code == 401
    sign_in(client, org["member"])
    assert client.get(url).status_code == 403
    for stranger in (participant, outsider):
        sign_in(client, stranger)
        assert client.get(url).status_code == 404
