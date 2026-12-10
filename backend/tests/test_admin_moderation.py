"""Модерація: блокування організацій, приховування й видалення проєктів, журнал дій (задача 510)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select

from app import auth
from app.models import (
    AdminAction,
    AdminActionEnum,
    Attendance,
    City,
    Feedback,
    FeedbackTargetEnum,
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
from app.notifications import SUPPORT_EMAIL
from app.services import project_join_requests
from tests.conftest import error_type, org_member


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
def admin_id(client: TestClient, make_user) -> int:
    user_id = make_user(RoleEnum.admin)
    sign_in(client, user_id)
    return user_id


@pytest.fixture
def org(db, make_user, city_id: int) -> dict[str, int]:
    """Схвалена організація: власник, адміністратор (має manage_projects) і рядовий учасник."""
    owner, manager, member = make_user(), make_user(), make_user()

    async def create(session) -> int:
        organization = Organization(
            name="Добрі справи",
            email="info@dobri.org.ua",
            phone="+380671234567",
            city_id=city_id,
            status=OrgStatusEnum.approved,
            created_by=owner,
        )
        organization.members.append(org_member(organization, owner, OrgMemberRoleEnum.owner))
        organization.members.append(org_member(organization, manager, OrgMemberRoleEnum.admin))
        organization.members.append(org_member(organization, member, OrgMemberRoleEnum.member))
        session.add(organization)
        await session.flush()
        return organization.id

    return {"id": db(create), "owner": owner, "manager": manager, "member": member}


@pytest.fixture
def make_project(db, org, city_id: int):
    counter = iter(range(1, 1000))

    def make(
        status: ProjectStatusEnum = ProjectStatusEnum.published,
        starts_at: datetime | None = None,
        organization_id: int | None = None,
        title: str | None = None,
    ) -> int:
        n = next(counter)
        start = starts_at or datetime.now(UTC) + timedelta(days=n)

        async def create(session) -> int:
            project = Project(
                organization_id=organization_id or org["id"],
                title=title or f"Проєкт {n}",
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


def add_request(db, org, project_id: int, user_id: int, status=JoinRequestStatusEnum.pending):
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


def add_attendance(db, project_id: int, user_id: int | None, hours: str) -> int:
    async def create(session) -> int:
        attendance = Attendance(project_id=project_id, user_id=user_id, hours=Decimal(hours))
        session.add(attendance)
        await session.flush()
        session.add(
            Feedback(
                attendance_id=attendance.id,
                target=FeedbackTargetEnum.project,
                author_id=user_id,
                rating=5,
            )
        )
        await session.flush()
        return attendance.id

    return db(create)


def notifications(db, user_id: int) -> list[Notification]:
    async def load(session) -> list[Notification]:
        result = await session.scalars(
            select(Notification).where(Notification.user_id == user_id).order_by(Notification.id)
        )
        return list(result)

    return db(load)


def actions(db) -> list[AdminAction]:
    async def load(session) -> list[AdminAction]:
        return list(await session.scalars(select(AdminAction).order_by(AdminAction.id)))

    return db(load)


def count(db, model, *conditions) -> int:
    async def load(session) -> int:
        return await session.scalar(select(func.count()).select_from(model).where(*conditions))

    return db(load)


def stored_project(db, project_id: int) -> Project | None:
    async def load(session) -> Project | None:
        project = await session.get(Project, project_id)
        if project is not None:
            await session.refresh(project)
        return project

    return db(load)


def catalog_ids(client: TestClient) -> list[int]:
    return [item["id"] for item in client.get("/api/projects").json()["items"]]


# --- Доступ ---

ENDPOINTS = [
    ("post", "/api/admin/organizations/1/block", {"reason": "x"}),
    ("post", "/api/admin/organizations/1/unblock", None),
    ("get", "/api/admin/projects", None),
    ("post", "/api/admin/projects/1/hide", {"reason": "x"}),
    ("post", "/api/admin/projects/1/unhide", None),
    ("delete", "/api/admin/projects/1", {"reason": "x"}),
    ("get", "/api/admin/actions", None),
]


@pytest.mark.parametrize(("method", "url", "body"), ENDPOINTS)
def test_only_platform_admin_has_access(
    client: TestClient, make_user, method: str, url: str, body
) -> None:
    assert client.request(method, url, json=body).status_code == 401

    sign_in(client, make_user())
    response = client.request(method, url, json=body)

    assert response.status_code == 403


# --- Блокування організацій ---


def block(client: TestClient, organization_id: int, reason="Скарги на шахрайство"):
    return client.post(f"/api/admin/organizations/{organization_id}/block", json={"reason": reason})


def test_admin_blocks_organization(client: TestClient, db, org, admin_id: int) -> None:
    response = block(client, org["id"])

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "blocked"
    assert body["blocked_reason"] == "Скарги на шахрайство"

    [notification] = notifications(db, org["owner"])
    assert notification.type == NotificationTypeEnum.organization_blocked
    # Текст адміністратора — останнім: його розділові знаки не ламають решти сповіщення
    assert notification.message.endswith("Причина: Скарги на шахрайство")
    assert SUPPORT_EMAIL in notification.message
    assert notification.audience_organization_id == org["id"]
    # Сповіщення лише власнику
    assert notifications(db, org["manager"]) == []

    [action] = actions(db)
    assert action.action == AdminActionEnum.organization_blocked
    assert (action.admin_id, action.organization_id) == (admin_id, org["id"])
    assert (action.object_name, action.reason) == ("Добрі справи", "Скарги на шахрайство")


def test_blocked_organization_disappears_but_members_see_reason(
    client: TestClient, db, org, make_project, admin_id: int
) -> None:
    project_id = make_project()
    assert project_id in catalog_ids(client)

    block(client, org["id"])

    assert project_id not in catalog_ids(client)
    assert client.get(f"/api/organizations/{org['id']}").status_code == 404
    sign_in(client, org["member"])
    profile = client.get("/api/organizations/me", params={"organization_id": org["id"]}).json()
    assert (profile["status"], profile["blocked_reason"]) == ("blocked", "Скарги на шахрайство")
    # Змінювати заблоковану організацію не можна (див. require_permission)
    sign_in(client, org["owner"])
    response = client.patch(f"/api/projects/{project_id}", json={"title": "Нова назва"})
    assert response.status_code == 403


def test_block_notifies_current_owner_not_creator(
    client: TestClient, db, make_user, city_id: int, admin_id: int
) -> None:
    creator, owner = make_user(), make_user()

    async def create(session) -> int:
        organization = Organization(
            name="Фонд",
            email="f@example.com",
            phone="+380671234567",
            city_id=city_id,
            status=OrgStatusEnum.approved,
            created_by=creator,
        )
        organization.members.append(org_member(organization, owner, OrgMemberRoleEnum.owner))
        session.add(organization)
        await session.flush()
        return organization.id

    organization_id = db(create)

    block(client, organization_id)

    assert len(notifications(db, owner)) == 1
    assert notifications(db, creator) == []


@pytest.mark.parametrize(
    "org_status", [OrgStatusEnum.pending, OrgStatusEnum.rejected, OrgStatusEnum.blocked]
)
def test_only_approved_organization_can_be_blocked(
    client: TestClient, db, org, admin_id: int, org_status
) -> None:
    async def change(session) -> None:
        (await session.get(Organization, org["id"])).status = org_status

    db(change)

    assert block(client, org["id"]).status_code == 409
    assert actions(db) == []


@pytest.mark.parametrize("body", [{}, {"reason": "   "}, {"reason": "x" * 2001}])
def test_block_requires_reason(client: TestClient, org, admin_id: int, body: dict) -> None:
    response = client.post(f"/api/admin/organizations/{org['id']}/block", json=body)

    assert response.status_code == 422


@pytest.mark.usefixtures("admin_id")
def test_block_unknown_organization_is_404(client: TestClient) -> None:
    assert block(client, 999_999_999).status_code == 404


def test_admin_unblocks_organization(
    client: TestClient, db, org, make_project, admin_id: int
) -> None:
    project_id = make_project()
    block(client, org["id"])

    response = client.post(
        f"/api/admin/organizations/{org['id']}/unblock", json={"reason": "Скаргу не підтверджено"}
    )

    assert response.status_code == 200
    body = response.json()
    assert (body["status"], body["blocked_reason"]) == ("approved", None)
    assert project_id in catalog_ids(client)
    # Причина блокування — лише для учасників і адмінки, у публічній сторінці її немає
    assert "blocked_reason" not in client.get(f"/api/organizations/{org['id']}").json()
    unblocked = notifications(db, org["owner"])[-1]
    assert unblocked.type == NotificationTypeEnum.organization_unblocked
    assert "Скаргу не підтверджено" in unblocked.message
    assert unblocked.audience_organization_id == org["id"]
    assert [a.action for a in actions(db)] == [
        AdminActionEnum.organization_blocked,
        AdminActionEnum.organization_unblocked,
    ]


def test_unblock_without_body(client: TestClient, db, org, admin_id: int) -> None:
    block(client, org["id"])

    response = client.post(f"/api/admin/organizations/{org['id']}/unblock")

    assert response.status_code == 200
    assert actions(db)[-1].reason is None


def test_only_blocked_organization_can_be_unblocked(client: TestClient, org, admin_id) -> None:
    assert client.post(f"/api/admin/organizations/{org['id']}/unblock").status_code == 409


# --- Приховування проєктів ---


def hide(client: TestClient, project_id: int, reason="Неправдивий опис"):
    return client.post(f"/api/admin/projects/{project_id}/hide", json={"reason": reason})


def test_admin_hides_project(client: TestClient, db, org, make_project, admin_id: int) -> None:
    project_id = make_project()

    response = hide(client, project_id)

    assert response.status_code == 200
    body = response.json()
    assert (body["status"], body["hidden_reason"]) == ("hidden", "Неправдивий опис")
    assert body["organization"] == {"id": org["id"], "name": "Добрі справи", "status": "approved"}

    # Учасникам з правом manage_projects: власнику й адміністратору, але не рядовому учаснику
    for user_id in (org["owner"], org["manager"]):
        [notification] = notifications(db, user_id)
        assert notification.type == NotificationTypeEnum.project_hidden
        assert notification.message.endswith("Причина: Неправдивий опис")
        assert notification.audience_organization_id == org["id"]
    assert notifications(db, org["member"]) == []

    [action] = actions(db)
    assert action.action == AdminActionEnum.project_hidden
    assert (action.project_id, action.organization_id) == (project_id, org["id"])


@pytest.mark.parametrize(
    "project_status",
    [
        ProjectStatusEnum.draft,
        ProjectStatusEnum.completed,
        ProjectStatusEnum.cancelled,
        ProjectStatusEnum.hidden,
    ],
)
def test_only_published_project_can_be_hidden(
    client: TestClient, make_project, admin_id: int, project_status
) -> None:
    project_id = make_project(status=project_status)

    assert hide(client, project_id).status_code == 409


@pytest.mark.usefixtures("admin_id")
def test_hide_unknown_project_is_404(client: TestClient) -> None:
    assert hide(client, 999_999_999).status_code == 404


def test_hidden_project_is_visible_only_to_its_organization(
    client: TestClient, make_user, org, make_project, admin_id: int
) -> None:
    project_id = make_project()
    hide(client, project_id)

    assert project_id not in catalog_ids(client)
    assert client.get(f"/api/organizations/{org['id']}").json()["projects"] == []
    sign_in(client, make_user())
    assert client.get(f"/api/projects/{project_id}").status_code == 404
    response = client.post(f"/api/projects/{project_id}/join-requests", json={})
    assert response.status_code == 404

    sign_in(client, org["member"])
    project = client.get(f"/api/projects/{project_id}").json()
    assert (project["status"], project["hidden_reason"]) == ("hidden", "Неправдивий опис")
    own = client.get(
        "/api/organizations/me/projects", params={"organization_id": org["id"], "status": "hidden"}
    ).json()
    assert [item["id"] for item in own["items"]] == [project_id]


def test_hidden_project_cannot_be_edited(
    client: TestClient, db, org, make_project, admin_id: int
) -> None:
    project_id = make_project()
    hide(client, project_id)
    sign_in(client, org["owner"])

    response = client.patch(f"/api/projects/{project_id}", json={"title": "Нова назва"})

    assert response.status_code == 409
    assert error_type(response) == "project_hidden"
    assert stored_project(db, project_id).title != "Нова назва"


@pytest.mark.parametrize("decision", ["accepted", "rejected"])
def test_requests_of_hidden_project_cannot_be_reviewed(
    client: TestClient, db, make_user, org, make_project, admin_id: int, decision: str
) -> None:
    project_id = make_project()
    request_id = add_request(db, org, project_id, make_user())
    hide(client, project_id)
    sign_in(client, org["owner"])

    response = client.patch(f"/api/join-requests/{request_id}", json={"status": decision})

    assert response.status_code == 409


def test_hours_cannot_be_credited_for_hidden_project(
    client: TestClient, db, make_user, org, make_project, admin_id: int
) -> None:
    project_id = make_project(starts_at=datetime.now(UTC) - timedelta(days=2))
    volunteer_id = make_user()
    add_request(db, org, project_id, volunteer_id, JoinRequestStatusEnum.accepted)
    hide(client, project_id)
    sign_in(client, org["owner"])

    response = client.post(
        f"/api/projects/{project_id}/attendances", json={"entries": [{"user_id": volunteer_id}]}
    )

    assert response.status_code == 409
    assert count(db, Attendance, Attendance.project_id == project_id) == 0


def test_volunteer_can_withdraw_from_hidden_project(
    client: TestClient, db, make_user, org, make_project, admin_id: int
) -> None:
    project_id = make_project()
    volunteer_id = make_user()
    request_id = add_request(db, org, project_id, volunteer_id, JoinRequestStatusEnum.accepted)
    hide(client, project_id)
    sign_in(client, volunteer_id)

    response = client.delete(f"/api/projects/{project_id}/my-request")

    assert response.status_code == 200
    assert response.json()["id"] == request_id
    assert response.json()["status"] == "cancelled"


def add_bare_attendance(db, project_id: int, user_id: int, hours: str = "3") -> int:
    """Участь без відгуків, щоб відгук могли залишити в самому тесті."""

    async def create(session) -> int:
        attendance = Attendance(project_id=project_id, user_id=user_id, hours=Decimal(hours))
        session.add(attendance)
        await session.flush()
        return attendance.id

    return db(create)


def test_organization_cannot_review_volunteer_of_hidden_project(
    client: TestClient, db, make_user, org, make_project, admin_id: int
) -> None:
    project_id = make_project(starts_at=datetime.now(UTC) - timedelta(days=2))
    attendance_id = add_bare_attendance(db, project_id, make_user())
    hide(client, project_id)
    sign_in(client, org["owner"])

    response = client.post(
        f"/api/attendances/{attendance_id}/feedback", json={"target": "volunteer", "rating": 5}
    )

    assert response.status_code == 409
    assert error_type(response) == "project_hidden"
    assert count(db, Feedback) == 0


def test_volunteer_can_review_hidden_project(
    client: TestClient, db, make_user, org, make_project, admin_id: int
) -> None:
    project_id = make_project(starts_at=datetime.now(UTC) - timedelta(days=2))
    volunteer_id = make_user()
    attendance_id = add_bare_attendance(db, project_id, volunteer_id)
    hide(client, project_id)
    sign_in(client, volunteer_id)

    response = client.post(
        f"/api/attendances/{attendance_id}/feedback", json={"target": "project", "rating": 2}
    )

    assert response.status_code == 201


def test_admin_unhides_project(client: TestClient, db, org, make_project, admin_id: int) -> None:
    project_id = make_project()
    hide(client, project_id)

    response = client.post(
        f"/api/admin/projects/{project_id}/unhide", json={"reason": "Опис виправлено"}
    )

    assert response.status_code == 200
    assert (response.json()["status"], response.json()["hidden_reason"]) == ("published", None)
    assert project_id in catalog_ids(client)
    unhidden = notifications(db, org["owner"])[-1]
    assert unhidden.type == NotificationTypeEnum.project_unhidden
    assert "Опис виправлено" in unhidden.message
    assert unhidden.audience_organization_id == org["id"]
    assert actions(db)[-1].action == AdminActionEnum.project_unhidden


def test_only_hidden_project_can_be_unhidden(client: TestClient, make_project, admin_id) -> None:
    project_id = make_project()

    assert client.post(f"/api/admin/projects/{project_id}/unhide").status_code == 409


# --- Видалення проєктів ---


def delete_project(client: TestClient, project_id: int, reason="Спам"):
    return client.request("delete", f"/api/admin/projects/{project_id}", json={"reason": reason})


def test_admin_deletes_project_with_everything_attached(
    client: TestClient, db, make_user, org, make_project, admin_id: int
) -> None:
    project_id = make_project(
        status=ProjectStatusEnum.completed, starts_at=datetime.now(UTC) - timedelta(days=5)
    )
    other_project_id = make_project()
    credited, absent, pending, rejected = make_user(), make_user(), make_user(), make_user()
    add_request(db, org, project_id, credited, JoinRequestStatusEnum.accepted)
    add_request(db, org, project_id, absent, JoinRequestStatusEnum.accepted)
    add_request(db, org, project_id, pending)
    add_request(db, org, project_id, rejected, JoinRequestStatusEnum.rejected)
    add_request(db, org, other_project_id, credited)
    add_attendance(db, project_id, credited, "3")
    add_attendance(db, project_id, absent, "0")
    # Знеособлений запис: акаунт волонтера вже видалено
    add_attendance(db, project_id, None, "2")

    response = delete_project(client, project_id, "Фейкова подія")

    assert response.status_code == 204
    assert stored_project(db, project_id) is None
    assert count(db, JoinRequest, JoinRequest.project_id == project_id) == 0
    assert count(db, Attendance, Attendance.project_id == project_id) == 0
    assert count(db, Feedback) == 0
    # Інші проєкти не зачеплено
    assert count(db, JoinRequest, JoinRequest.project_id == other_project_id) == 1

    for user_id in (org["owner"], org["manager"]):
        [notification] = notifications(db, user_id)
        assert notification.type == NotificationTypeEnum.project_deleted
        assert notification.message.endswith("Причина: Фейкова подія")
        assert notification.audience_organization_id == org["id"]
        assert notification.payload == {
            "organization_id": org["id"],
            "project_id": project_id,
            "reason": "Фейкова подія",
        }
    [for_credited] = notifications(db, credited)
    assert for_credited.type == NotificationTypeEnum.project_deleted
    assert "анульовано" in for_credited.message
    assert for_credited.message.endswith("Причина: Фейкова подія")
    assert for_credited.audience_organization_id is None
    for user_id in (absent, pending):
        [notification] = notifications(db, user_id)
        assert "анульовано" not in notification.message
    assert notifications(db, rejected) == []
    assert notifications(db, org["member"]) == []

    # Журнал пам'ятає видалений проєкт
    [action] = actions(db)
    assert action.action == AdminActionEnum.project_deleted
    assert (action.project_id, action.reason) == (project_id, "Фейкова подія")
    assert action.object_name.startswith("Проєкт")


def test_manager_who_volunteered_gets_both_notifications(
    client: TestClient, db, org, make_project, admin_id: int
) -> None:
    project_id = make_project(
        status=ProjectStatusEnum.completed, starts_at=datetime.now(UTC) - timedelta(days=5)
    )
    add_request(db, org, project_id, org["manager"], JoinRequestStatusEnum.accepted)
    add_attendance(db, project_id, org["manager"], "3")

    delete_project(client, project_id, "Фейкова подія")

    # У кабінет організації — про проєкт; особисто — про анульовані години
    for_organization, personal = notifications(db, org["manager"])
    assert for_organization.audience_organization_id == org["id"]
    assert "анульовано" not in for_organization.message
    assert personal.audience_organization_id is None
    assert "анульовано" in personal.message


def test_deleted_hours_leave_volunteer_balance(
    client: TestClient, db, make_user, org, make_project, admin_id: int
) -> None:
    past = datetime.now(UTC) - timedelta(days=5)
    deleted_id = make_project(status=ProjectStatusEnum.completed, starts_at=past)
    kept_id = make_project(status=ProjectStatusEnum.completed, starts_at=past)
    volunteer_id = make_user()
    add_attendance(db, deleted_id, volunteer_id, "3")
    add_attendance(db, kept_id, volunteer_id, "2")

    delete_project(client, deleted_id)

    async def total(session) -> Decimal:
        return await session.scalar(
            select(func.sum(Attendance.hours)).where(Attendance.user_id == volunteer_id)
        )

    assert db(total) == Decimal("2")


def test_apply_to_project_deleted_meanwhile_is_404(
    client: TestClient, make_user, make_project, monkeypatch: pytest.MonkeyPatch
) -> None:
    project_id = make_project()
    sign_in(client, make_user())

    async def delete_then_count(db_session, project_id_: int) -> int:
        # Адміністратор видаляє проєкт між перевірками й записом заявки
        await db_session.execute(delete(Project).where(Project.id == project_id_))
        return 0

    monkeypatch.setattr(project_join_requests, "count_accepted", delete_then_count)

    response = client.post(f"/api/projects/{project_id}/join-requests", json={})

    assert response.status_code == 404
    assert error_type(response) == "project_not_found"


def test_duplicate_request_created_meanwhile_is_409(
    client: TestClient, db, org, make_user, make_project, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Та сама гонка для дубліката: паралельний запит встиг записати таку саму заявку."""
    project_id = make_project()
    volunteer_id = make_user()
    sign_in(client, volunteer_id)

    async def insert_duplicate_then_count(db_session, project_id_: int) -> int:
        db_session.add(
            JoinRequest(
                user_id=volunteer_id,
                target=JoinRequestTargetEnum.project,
                organization_id=org["id"],
                project_id=project_id_,
            )
        )
        await db_session.flush()
        return 0

    monkeypatch.setattr(project_join_requests, "count_accepted", insert_duplicate_then_count)

    response = client.post(f"/api/projects/{project_id}/join-requests", json={})

    assert response.status_code == 409


@pytest.mark.parametrize("project_status", list(ProjectStatusEnum))
def test_project_in_any_status_can_be_deleted(
    client: TestClient, db, make_project, admin_id: int, project_status
) -> None:
    project_id = make_project(status=project_status)

    assert delete_project(client, project_id).status_code == 204
    assert stored_project(db, project_id) is None


@pytest.mark.usefixtures("admin_id")
def test_delete_requires_reason(client: TestClient, db, make_project) -> None:
    project_id = make_project()

    response = client.request("delete", f"/api/admin/projects/{project_id}", json={})

    assert response.status_code == 422
    assert stored_project(db, project_id) is not None


@pytest.mark.usefixtures("admin_id")
def test_delete_unknown_project_is_404(client: TestClient) -> None:
    assert delete_project(client, 999_999_999).status_code == 404


# --- Список проєктів ---


def test_admin_lists_all_projects(
    client: TestClient, db, make_user, org, make_project, admin_id: int
) -> None:
    draft_id = make_project(status=ProjectStatusEnum.draft, title="Чернетка прибирання")
    published_id = make_project(title="Прибирання парку")
    hidden_id = make_project(status=ProjectStatusEnum.hidden, title="Збір речей")

    page = client.get("/api/admin/projects").json()

    assert page["total"] == 3
    # Нові першими
    assert [item["id"] for item in page["items"]] == [hidden_id, published_id, draft_id]
    item = page["items"][1]
    # Адміністратор бачить точні час і місце
    assert item["address"] == "вул. Городоцька, 1"
    assert item["details_hidden"] is False
    assert item["organization"]["id"] == org["id"]

    hidden_only = client.get("/api/admin/projects", params={"status": "hidden"}).json()
    assert [item["id"] for item in hidden_only["items"]] == [hidden_id]
    found = client.get("/api/admin/projects", params={"search": "прибирання"}).json()
    assert found["total"] == 2
    paged = client.get("/api/admin/projects", params={"limit": 1, "offset": 1}).json()
    assert (paged["total"], [i["id"] for i in paged["items"]]) == (3, [published_id])


def test_admin_sees_which_projects_can_be_hidden(
    client: TestClient, make_project, admin_id: int
) -> None:
    # Подія минула, але в БД проєкт опублікований: API віддає completed, а приховати його можна
    ended_id = make_project(starts_at=datetime.now(UTC) - timedelta(days=2))
    published_id = make_project()
    completed_id = make_project(
        status=ProjectStatusEnum.completed, starts_at=datetime.now(UTC) - timedelta(days=5)
    )
    hidden_id = make_project(status=ProjectStatusEnum.hidden)
    draft_id = make_project(status=ProjectStatusEnum.draft)

    items = client.get("/api/admin/projects").json()["items"]

    assert {item["id"]: (item["status"], item["can_hide"]) for item in items} == {
        ended_id: ("completed", True),
        published_id: ("published", True),
        completed_id: ("completed", False),
        hidden_id: ("hidden", False),
        draft_id: ("draft", False),
    }
    response = hide(client, ended_id)
    assert response.status_code == 200
    assert (response.json()["status"], response.json()["can_hide"]) == ("hidden", False)


def test_admin_filters_projects_by_organization(
    client: TestClient, db, city_id: int, org, make_project, admin_id: int
) -> None:
    async def create(session) -> int:
        organization = Organization(
            name="Інший фонд",
            email="o@example.com",
            phone="+380671234567",
            city_id=city_id,
            status=OrgStatusEnum.approved,
            created_by=org["owner"],
        )
        organization.members.append(org_member(organization, org["owner"], OrgMemberRoleEnum.owner))
        session.add(organization)
        await session.flush()
        return organization.id

    make_project()
    other_org_id = db(create)
    foreign_id = make_project(organization_id=other_org_id)

    page = client.get("/api/admin/projects", params={"organization_id": other_org_id}).json()

    assert [item["id"] for item in page["items"]] == [foreign_id]


# --- Журнал дій ---


def test_review_and_moderation_are_logged(
    client: TestClient, db, make_user, city_id: int, org, make_project, admin_id: int
) -> None:
    async def create(session) -> int:
        organization = Organization(
            name="Нова організація",
            email="n@example.com",
            phone="+380671234567",
            city_id=city_id,
            created_by=org["owner"],
        )
        organization.members.append(org_member(organization, org["owner"], OrgMemberRoleEnum.owner))
        session.add(organization)
        await session.flush()
        return organization.id

    pending_id = db(create)
    client.post(
        f"/api/admin/organizations/{pending_id}/review",
        json={"decision": "rejected", "comment": "Немає ЄДРПОУ"},
    )
    project_id = make_project()
    hide(client, project_id)

    page = client.get("/api/admin/actions").json()

    assert page["total"] == 2
    latest, first = page["items"]
    assert latest["action"] == "project_hidden"
    assert latest["project_id"] == project_id
    assert first["action"] == "organization_rejected"
    assert (first["organization_id"], first["object_name"]) == (pending_id, "Нова організація")
    assert first["reason"] == "Немає ЄДРПОУ"
    [rejection] = [
        n
        for n in notifications(db, org["owner"])
        if n.type == NotificationTypeEnum.organization_rejected
    ]
    assert rejection.message.endswith("Причина: Немає ЄДРПОУ")
    assert first["admin"]["id"] == admin_id
    assert set(first["admin"]) == {"id", "email", "first_name", "last_name"}

    paged = client.get("/api/admin/actions", params={"limit": 1, "offset": 1}).json()
    assert [item["action"] for item in paged["items"]] == ["organization_rejected"]


def test_approval_is_logged_without_reason(
    client: TestClient, db, city_id: int, org, admin_id: int
) -> None:
    async def create(session) -> int:
        organization = Organization(
            name="Ще одна",
            email="s@example.com",
            phone="+380671234567",
            city_id=city_id,
            created_by=org["owner"],
        )
        organization.members.append(org_member(organization, org["owner"], OrgMemberRoleEnum.owner))
        session.add(organization)
        await session.flush()
        return organization.id

    pending_id = db(create)

    client.post(f"/api/admin/organizations/{pending_id}/review", json={"decision": "approved"})

    [action] = actions(db)
    assert (action.action, action.reason) == (AdminActionEnum.organization_approved, None)


def test_actions_are_filtered_by_organization(
    client: TestClient, db, org, make_project, admin_id: int
) -> None:
    project_id = make_project()
    hide(client, project_id)
    block(client, org["id"])

    own = client.get("/api/admin/actions", params={"organization_id": org["id"]}).json()
    other = client.get("/api/admin/actions", params={"organization_id": org["id"] + 1}).json()

    # І дії з самою організацією, і дії з її проєктами
    assert [item["action"] for item in own["items"]] == ["organization_blocked", "project_hidden"]
    assert own["total"] == 2
    assert other == {"items": [], "total": 0}
