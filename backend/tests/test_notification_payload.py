"""payload сповіщень і кількість проєктів у списку організацій (задача 507)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import auth
from app.models import (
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
    RoleEnum,
    User,
)
from app.services import join_requests as join_requests_service
from tests.conftest import org_member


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
    counter = iter(range(1, 1000))

    def make(role: RoleEnum = RoleEnum.user) -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"google-{n}",
                email=f"user{n}@example.com",
                first_name="Тарас",
                last_name="Шевченко",
                nickname=f"user_{n}",
                phone="+380671234567",
                birth_date=date(1990, 3, 9),
                city_id=city_id,
                platform_role=role,
            )
            session.add(user)
            await session.flush()
            return user.id

        return db(create)

    return make


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


@pytest.fixture
def make_org(db, make_user, city_id: int):
    def make(status: OrgStatusEnum = OrgStatusEnum.approved) -> dict[str, int]:
        owner, member = make_user(), make_user()

        async def create(session) -> int:
            organization = Organization(
                name="Добрі справи",
                email="info@dobri.org.ua",
                phone="+380671234567",
                city_id=city_id,
                status=status,
                created_by=owner,
            )
            organization.members.append(org_member(organization, owner, OrgMemberRoleEnum.owner))
            organization.members.append(org_member(organization, member, OrgMemberRoleEnum.member))
            session.add(organization)
            await session.flush()
            return organization.id

        return {"id": db(create), "owner": owner, "member": member}

    return make


@pytest.fixture
def org(make_org) -> dict[str, int]:
    return make_org()


@pytest.fixture
def make_project(db, org, city_id: int):
    def make(
        status: ProjectStatusEnum = ProjectStatusEnum.published,
        starts_at: datetime | None = None,
        organization_id: int | None = None,
    ) -> int:
        start = starts_at or datetime.now(UTC) + timedelta(days=3)

        async def create(session) -> int:
            project = Project(
                organization_id=organization_id or org["id"],
                title="Прибирання парку",
                description="Опис",
                starts_at=start,
                ends_at=start + timedelta(hours=3),
                is_online=False,
                city_id=city_id,
                address="вул. Городоцька, 1",
                capacity=10,
                volunteer_hours=Decimal("3"),
                status=status,
                published_at=None if status == ProjectStatusEnum.draft else datetime.now(UTC),
            )
            session.add(project)
            await session.flush()
            return project.id

        return db(create)

    return make


def add_project_request(db, org, project_id: int, user_id: int, status) -> int:
    async def create(session) -> int:
        request = JoinRequest(
            user_id=user_id,
            target=JoinRequestTargetEnum.project,
            organization_id=org["id"],
            project_id=project_id,
            status=status,
        )
        session.add(request)
        await session.flush()
        return request.id

    return db(create)


def last_notification(db, user_id: int, type_: NotificationTypeEnum) -> Notification:
    async def load(session) -> Notification:
        return await session.scalar(
            select(Notification)
            .where(Notification.user_id == user_id, Notification.type == type_)
            .order_by(Notification.id.desc())
            .limit(1)
        )

    notification = db(load)
    assert notification is not None, f"no {type_} for user {user_id}"
    return notification


# --- Кількість проєктів у списку організацій ---


def test_organization_list_counts_active_projects(
    client: TestClient, org, make_org, make_project
) -> None:
    past = datetime.now(UTC) - timedelta(days=2)
    make_project()
    make_project()
    # Не рахуються: чернетка, завершений, скасований, прихований і вже минулий опублікований
    make_project(status=ProjectStatusEnum.draft)
    make_project(status=ProjectStatusEnum.completed, starts_at=past)
    make_project(status=ProjectStatusEnum.cancelled)
    make_project(status=ProjectStatusEnum.hidden)
    make_project(starts_at=past)
    empty = make_org()

    items = {item["id"]: item for item in client.get("/api/organizations").json()["items"]}

    assert items[org["id"]]["projects_count"] == 2
    assert items[empty["id"]]["projects_count"] == 0


# --- payload: заявки ---


def test_organization_join_request_payload(client: TestClient, db, make_user, org) -> None:
    volunteer_id = make_user()
    sign_in(client, volunteer_id)
    request_id = client.post(f"/api/organizations/{org['id']}/join-requests", json={}).json()["id"]

    received = last_notification(db, org["owner"], NotificationTypeEnum.join_request_received)
    assert received.payload == {"organization_id": org["id"], "join_request_id": request_id}

    sign_in(client, org["owner"])
    client.patch(f"/api/join-requests/{request_id}", json={"status": "accepted"})

    accepted = last_notification(db, volunteer_id, NotificationTypeEnum.join_request_accepted)
    # Без project_id: це заявка на вступ, тож шлях — сторінка організації
    assert accepted.payload == {"organization_id": org["id"], "join_request_id": request_id}


def test_project_join_request_payload(client: TestClient, db, make_user, org, make_project) -> None:
    project_id = make_project()
    volunteer_id = make_user()
    sign_in(client, volunteer_id)
    request_id = client.post(f"/api/projects/{project_id}/join-requests", json={}).json()["id"]
    expected = {
        "organization_id": org["id"],
        "project_id": project_id,
        "join_request_id": request_id,
    }

    received = last_notification(db, org["owner"], NotificationTypeEnum.join_request_received)
    assert received.payload == expected

    sign_in(client, org["owner"])
    client.patch(f"/api/join-requests/{request_id}", json={"status": "rejected"})
    rejected = last_notification(db, volunteer_id, NotificationTypeEnum.join_request_rejected)
    assert rejected.payload == expected


def test_cancelled_project_request_payload(
    client: TestClient, db, make_user, org, make_project
) -> None:
    project_id = make_project()
    volunteer_id = make_user()
    request_id = add_project_request(
        db, org, project_id, volunteer_id, JoinRequestStatusEnum.pending
    )
    sign_in(client, volunteer_id)

    client.delete(f"/api/projects/{project_id}/my-request")

    cancelled = last_notification(db, org["owner"], NotificationTypeEnum.join_request_cancelled)
    assert cancelled.payload == {
        "organization_id": org["id"],
        "project_id": project_id,
        "join_request_id": request_id,
    }


def test_duplicate_organization_request_created_meanwhile_is_409(
    client: TestClient, db, make_user, org, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Паралельний запит встиг записати таку саму заявку на вступ між перевіркою й записом."""
    volunteer_id = make_user()
    sign_in(client, volunteer_id)

    async def insert_duplicate(db_session, user_id: int, organization_id: int) -> bool:
        db_session.add(
            JoinRequest(
                user_id=user_id,
                target=JoinRequestTargetEnum.organization,
                organization_id=organization_id,
            )
        )
        await db_session.flush()
        return False

    monkeypatch.setattr(join_requests_service, "_has_pending_request", insert_duplicate)

    response = client.post(f"/api/organizations/{org['id']}/join-requests", json={})

    assert response.status_code == 409


# --- payload: проєкти й години ---


def test_project_updated_payload(client: TestClient, db, make_user, org, make_project) -> None:
    project_id = make_project()
    volunteer_id = make_user()
    add_project_request(db, org, project_id, volunteer_id, JoinRequestStatusEnum.accepted)
    sign_in(client, org["owner"])
    start = datetime.now(UTC) + timedelta(days=10)

    response = client.patch(
        f"/api/projects/{project_id}",
        json={"starts_at": start.isoformat(), "ends_at": (start + timedelta(hours=2)).isoformat()},
    )

    assert response.status_code == 200
    updated = last_notification(db, volunteer_id, NotificationTypeEnum.project_updated)
    assert updated.payload == {"organization_id": org["id"], "project_id": project_id}


def test_hours_and_review_payloads(client: TestClient, db, make_user, org, make_project) -> None:
    project_id = make_project(starts_at=datetime.now(UTC) - timedelta(days=2))
    volunteer_id = make_user()
    add_project_request(db, org, project_id, volunteer_id, JoinRequestStatusEnum.accepted)
    sign_in(client, org["owner"])

    client.post(
        f"/api/projects/{project_id}/attendances", json={"entries": [{"user_id": volunteer_id}]}
    )

    expected = {"organization_id": org["id"], "project_id": project_id}
    assert last_notification(db, volunteer_id, NotificationTypeEnum.hours_credited).payload == (
        expected
    )
    review = last_notification(db, volunteer_id, NotificationTypeEnum.review_available)
    assert review.payload == expected


# --- payload: організація ---


def test_member_removed_payload(client: TestClient, db, org) -> None:
    sign_in(client, org["owner"])

    client.delete(f"/api/organizations/{org['id']}/members/{org['member']}")

    removed = last_notification(db, org["member"], NotificationTypeEnum.member_removed)
    assert removed.payload == {"organization_id": org["id"]}


def test_organization_review_payloads(client: TestClient, db, make_user, make_org) -> None:
    admin_id = make_user(RoleEnum.admin)
    rejected_org = make_org(OrgStatusEnum.pending)
    approved_org = make_org(OrgStatusEnum.pending)
    sign_in(client, admin_id)

    client.post(
        f"/api/admin/organizations/{rejected_org['id']}/review",
        json={"decision": "rejected", "comment": "Немає ЄДРПОУ"},
    )
    client.post(
        f"/api/admin/organizations/{approved_org['id']}/review", json={"decision": "approved"}
    )

    rejection = last_notification(
        db, rejected_org["owner"], NotificationTypeEnum.organization_rejected
    )
    assert rejection.payload == {"organization_id": rejected_org["id"], "reason": "Немає ЄДРПОУ"}
    approval = last_notification(
        db, approved_org["owner"], NotificationTypeEnum.organization_approved
    )
    # Причини в схваленні немає, і ключа без значення не зберігаємо
    assert approval.payload == {"organization_id": approved_org["id"]}


def test_organization_submitted_payload(client: TestClient, db, make_user, city_id: int) -> None:
    admin_id = make_user(RoleEnum.admin)
    sign_in(client, make_user())

    organization_id = client.post(
        "/api/organizations",
        json={
            "name": "Нова організація",
            "email": "n@example.com",
            "phone": "+380671234567",
            "city_id": city_id,
        },
    ).json()["id"]

    submitted = last_notification(db, admin_id, NotificationTypeEnum.organization_submitted)
    assert submitted.payload == {"organization_id": organization_id}


# --- payload: модерація ---


def test_moderation_payloads(client: TestClient, db, make_user, org, make_project) -> None:
    project_id = make_project()
    sign_in(client, make_user(RoleEnum.admin))

    client.post(f"/api/admin/projects/{project_id}/hide", json={"reason": "Неправдивий опис"})
    client.post(f"/api/admin/organizations/{org['id']}/block", json={"reason": "Скарги"})
    client.post(f"/api/admin/organizations/{org['id']}/unblock")

    hidden = last_notification(db, org["owner"], NotificationTypeEnum.project_hidden)
    assert hidden.payload == {
        "organization_id": org["id"],
        "project_id": project_id,
        "reason": "Неправдивий опис",
    }
    blocked = last_notification(db, org["owner"], NotificationTypeEnum.organization_blocked)
    assert blocked.payload == {"organization_id": org["id"], "reason": "Скарги"}
    unblocked = last_notification(db, org["owner"], NotificationTypeEnum.organization_unblocked)
    assert unblocked.payload == {"organization_id": org["id"]}


def test_api_returns_full_payload(client: TestClient, db, org, make_project, make_user) -> None:
    project_id = make_project()
    sign_in(client, make_user(RoleEnum.admin))
    client.post(f"/api/admin/projects/{project_id}/hide", json={"reason": "Неправдивий опис"})
    sign_in(client, org["owner"])

    [notification] = client.get("/api/notifications").json()

    assert notification["type"] == "project_hidden"
    assert notification["payload"] == {
        "organization_id": org["id"],
        "project_id": project_id,
        "join_request_id": None,
        "invitation_id": None,
        "user_id": None,
        "reason": "Неправдивий опис",
    }
