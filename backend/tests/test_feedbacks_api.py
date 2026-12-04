"""Відгуки після підтвердженої участі з ненульовими годинами (R-28)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy import event as sa_event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import auth
from app.db import engine
from app.models import (
    Attendance,
    City,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from tests.conftest import add_org_member, org_member

STARTED_AT = datetime.now(UTC).replace(microsecond=0) - timedelta(days=2)
ENDED_AT = STARTED_AT + timedelta(days=1)


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def post_feedback(client: TestClient, attendance_id: int, **body):
    return client.post(f"/api/attendances/{attendance_id}/feedback", json=body)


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

    def make(
        *,
        first_name: str = "Тарас",
        last_name: str = "Шевченко",
    ) -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"fb-google-{n}",
                email=f"fb_user_{n}@example.com",
                first_name=first_name,
                last_name=last_name,
                nickname=f"fb_user_{n}",
                phone="+380671234567",
                birth_date=date(1990, 3, 9),
                city_id=city_id,
            )
            session.add(user)
            await session.flush()
            return user.id

        return db(create)

    return make


@pytest.fixture
def make_org(db, city_id: int, make_user):
    counter = iter(range(1, 1000))

    def make(
        *,
        name: str | None = None,
        status: OrgStatusEnum = OrgStatusEnum.approved,
        owner_id: int | None = None,
    ) -> tuple[int, int]:
        n = next(counter)
        uid = owner_id or make_user()

        async def create(session) -> tuple[int, int]:
            org = Organization(
                name=name or f"Фонд {n}",
                email=f"fb_org_{n}@example.com",
                phone="+380679998877",
                city_id=city_id,
                status=status,
                created_by=uid,
            )
            org.members.append(org_member(org, uid, OrgMemberRoleEnum.owner))
            session.add(org)
            await session.flush()
            return org.id, uid

        return db(create)

    return make


@pytest.fixture
def make_project(db):
    def make(organization_id: int, **changes) -> int:
        fields = {
            "title": "Прибирання парку",
            "description": "Опис",
            "starts_at": STARTED_AT,
            "ends_at": ENDED_AT,
            "is_online": True,
            "capacity": 10,
            "volunteer_hours": Decimal("2"),
            "categories": ["ecology"],
            "status": ProjectStatusEnum.published,
            "published_at": STARTED_AT - timedelta(days=5),
        } | changes

        async def create(session) -> int:
            project = Project(organization_id=organization_id, **fields)
            session.add(project)
            await session.flush()
            return project.id

        return db(create)

    return make


def add_member(db, org_id: int, user_id: int, role: OrgMemberRoleEnum) -> None:
    async def create(session) -> None:
        await add_org_member(session, org_id, user_id, role)

    db(create)


def add_custom_member(
    db, org_id: int, user_id: int, name: str, *permissions: OrgPermissionEnum
) -> None:
    async def create(session) -> None:
        role = OrganizationRole(
            organization_id=org_id,
            name=name,
            permissions=[p.value for p in permissions],
        )
        session.add(role)
        await session.flush()
        session.add(OrganizationMember(organization_id=org_id, user_id=user_id, role_id=role.id))

    db(create)


def add_attendance(
    db,
    project_id: int,
    user_id: int | None,
    *,
    hours: str = "2.50",
    confirmed_by: int | None = None,
) -> int:
    async def create(session) -> int:
        attendance = Attendance(
            project_id=project_id,
            user_id=user_id,
            hours=Decimal(hours),
            confirmed_by=confirmed_by,
        )
        session.add(attendance)
        await session.flush()
        return attendance.id

    return db(create)


def add_accepted_request(db, org_id: int, project_id: int, user_id: int) -> None:
    """Схвалена заявка, без якої участі не буває; саме вона відкриває організації відгуки."""

    async def create(session) -> None:
        session.add(
            JoinRequest(
                user_id=user_id,
                organization_id=org_id,
                project_id=project_id,
                target=JoinRequestTargetEnum.project,
                status=JoinRequestStatusEnum.accepted,
            )
        )

    db(create)


@pytest.fixture
def scenario(db, make_user, make_org, make_project) -> dict[str, int]:
    org_id, owner_id = make_org(name="Благодійний фонд")
    admin_id = make_user(first_name="Ольга", last_name="Кобилянська")
    member_id = make_user(first_name="Леся", last_name="Українка")
    alice_id = make_user(first_name="Аліса", last_name="Лідделл")
    bob_id = make_user(first_name="Боб", last_name="Марлі")
    outsider_id = make_user(first_name="Сторонній", last_name="Користувач")
    add_member(db, org_id, admin_id, OrgMemberRoleEnum.admin)
    add_member(db, org_id, member_id, OrgMemberRoleEnum.member)
    project_id = make_project(org_id)
    alice_attendance_id = add_attendance(db, project_id, alice_id, hours="2.50")
    bob_attendance_id = add_attendance(db, project_id, bob_id, hours="3.00")
    zero_attendance_id = add_attendance(db, project_id, member_id, hours="0")
    return {
        "org": org_id,
        "owner": owner_id,
        "admin": admin_id,
        "member": member_id,
        "alice": alice_id,
        "bob": bob_id,
        "outsider": outsider_id,
        "project": project_id,
        "alice_attendance": alice_attendance_id,
        "bob_attendance": bob_attendance_id,
        "zero_attendance": zero_attendance_id,
    }


# =====================================================================
# POST /api/attendances/{id}/feedback
# =====================================================================


def test_volunteer_leaves_project_feedback_with_trimmed_comment(
    client: TestClient, scenario
) -> None:
    sign_in(client, scenario["alice"])

    response = post_feedback(
        client,
        scenario["alice_attendance"],
        target="project",
        rating=5,
        comment="  Чудова організація!  ",
    )

    assert response.status_code == 201
    data = response.json()
    assert data["attendance_id"] == scenario["alice_attendance"]
    assert data["target"] == "project"
    assert data["author_id"] == scenario["alice"]
    assert data["rating"] == 5
    assert data["comment"] == "Чудова організація!"
    assert "created_at" in data


@pytest.mark.parametrize("comment", [None, "", "   "])
def test_blank_or_missing_comment_is_stored_as_null(
    client: TestClient, scenario, comment: str | None
) -> None:
    sign_in(client, scenario["alice"])
    body = {"target": "project", "rating": 4}
    if comment is not None:
        body["comment"] = comment

    response = client.post(f"/api/attendances/{scenario['alice_attendance']}/feedback", json=body)

    assert response.status_code == 201
    assert response.json()["comment"] is None


@pytest.mark.parametrize("role_key", ["owner", "admin"])
def test_org_owner_or_admin_leaves_volunteer_feedback(
    client: TestClient, scenario, role_key: str
) -> None:
    sign_in(client, scenario[role_key])

    response = post_feedback(
        client,
        scenario["alice_attendance"],
        target="volunteer",
        rating=5,
        comment="Відповідальна волонтерка",
    )

    assert response.status_code == 201
    data = response.json()
    assert data["target"] == "volunteer"
    assert data["author_id"] == scenario[role_key]
    assert data["rating"] == 5


def test_both_sides_can_leave_feedback_for_same_attendance(client: TestClient, scenario) -> None:
    sign_in(client, scenario["alice"])
    r1 = post_feedback(client, scenario["alice_attendance"], target="project", rating=5)
    sign_in(client, scenario["owner"])
    r2 = post_feedback(client, scenario["alice_attendance"], target="volunteer", rating=4)

    assert r1.status_code == 201
    assert r2.status_code == 201


@pytest.mark.parametrize(
    ("actor_key", "target"),
    [("alice", "project"), ("owner", "volunteer")],
)
def test_repeated_feedback_returns_409(
    client: TestClient, scenario, actor_key: str, target: str
) -> None:
    sign_in(client, scenario[actor_key])
    assert (
        post_feedback(client, scenario["alice_attendance"], target=target, rating=5).status_code
        == 201
    )

    second = post_feedback(client, scenario["alice_attendance"], target=target, rating=1)

    assert second.status_code == 409


def test_zero_hours_rejects_feedback_with_409(client: TestClient, scenario) -> None:
    # R-28: без нарахованих годин (> 0) відгук неможливий для обох сторін
    sign_in(client, scenario["member"])
    r_vol = post_feedback(client, scenario["zero_attendance"], target="project", rating=5)
    sign_in(client, scenario["owner"])
    r_org = post_feedback(client, scenario["zero_attendance"], target="volunteer", rating=5)

    assert r_vol.status_code == 409
    assert r_org.status_code == 409


def test_feedback_becomes_allowed_after_zero_hours_corrected_to_positive(
    client: TestClient, scenario
) -> None:
    sign_in(client, scenario["owner"])
    patch_res = client.patch(
        f"/api/projects/{scenario['project']}/attendances/{scenario['member']}",
        json={"hours": "1.5"},
    )
    assert patch_res.status_code == 200

    assert (
        post_feedback(client, scenario["zero_attendance"], target="volunteer", rating=4).status_code
        == 201
    )
    sign_in(client, scenario["member"])
    assert (
        post_feedback(client, scenario["zero_attendance"], target="project", rating=5).status_code
        == 201
    )


def test_org_member_participant_can_review_project_but_not_volunteer(
    client: TestClient, db, scenario, make_project
) -> None:
    project_id = make_project(scenario["org"])
    att_id = add_attendance(db, project_id, scenario["member"], hours="2.00")
    sign_in(client, scenario["member"])

    assert post_feedback(client, att_id, target="project", rating=5).status_code == 201
    assert post_feedback(client, att_id, target="volunteer", rating=5).status_code == 403


def test_member_with_leave_reviews_cannot_review_own_attendance(
    client: TestClient, db, scenario, make_user, make_project
) -> None:
    reviewer_id = make_user()
    add_custom_member(
        db, scenario["org"], reviewer_id, "Рецензент", OrgPermissionEnum.leave_reviews
    )
    att_id = add_attendance(db, make_project(scenario["org"]), reviewer_id, hours="3.00")
    sign_in(client, reviewer_id)

    response = post_feedback(client, att_id, target="volunteer", rating=5)
    assert response.status_code == 403
    assert response.json()["detail"] == "You cannot leave feedback about yourself"
    # Про проєкт як волонтер — можна
    assert post_feedback(client, att_id, target="project", rating=5).status_code == 201


def test_role_mismatch_returns_403(client: TestClient, scenario) -> None:
    sign_in(client, scenario["owner"])
    assert (
        post_feedback(client, scenario["alice_attendance"], target="project", rating=5).status_code
        == 403
    )

    sign_in(client, scenario["alice"])
    assert (
        post_feedback(
            client, scenario["alice_attendance"], target="volunteer", rating=5
        ).status_code
        == 403
    )

    sign_in(client, scenario["member"])
    assert (
        post_feedback(client, scenario["alice_attendance"], target="project", rating=5).status_code
        == 403
    )
    assert (
        post_feedback(
            client, scenario["alice_attendance"], target="volunteer", rating=5
        ).status_code
        == 403
    )


def test_blocked_organization_cannot_leave_volunteer_feedback(
    client: TestClient, db, scenario
) -> None:
    async def block(session) -> None:
        (await session.get(Organization, scenario["org"])).status = OrgStatusEnum.blocked

    db(block)
    sign_in(client, scenario["owner"])

    assert (
        post_feedback(
            client, scenario["alice_attendance"], target="volunteer", rating=5
        ).status_code
        == 403
    )


def test_outsider_and_unknown_attendance_return_404(client: TestClient, scenario, make_org) -> None:
    _, other_owner = make_org()
    for actor_id in (scenario["outsider"], other_owner):
        sign_in(client, actor_id)
        assert (
            post_feedback(
                client, scenario["alice_attendance"], target="volunteer", rating=5
            ).status_code
            == 404
        )
        assert (
            post_feedback(
                client, scenario["alice_attendance"], target="project", rating=5
            ).status_code
            == 404
        )

    sign_in(client, scenario["owner"])
    assert post_feedback(client, 999999, target="volunteer", rating=5).status_code == 404


def test_deleted_volunteer_attendance_rejects_volunteer_feedback_409(
    client: TestClient, db, scenario
) -> None:
    async def delete_alice(session) -> None:
        session.expunge_all()
        await session.execute(delete(User).where(User.id == scenario["alice"]))

    db(delete_alice)
    sign_in(client, scenario["owner"])

    response = post_feedback(client, scenario["alice_attendance"], target="volunteer", rating=5)

    assert response.status_code == 409


def test_deleted_caller_token_returns_401(client: TestClient, db, scenario) -> None:
    sign_in(client, scenario["alice"])

    async def delete_alice(session) -> None:
        session.expunge_all()
        await session.execute(delete(User).where(User.id == scenario["alice"]))

    db(delete_alice)

    assert (
        post_feedback(client, scenario["alice_attendance"], target="project", rating=5).status_code
        == 401
    )


def test_unauthenticated_post_feedback_returns_401(client: TestClient, scenario) -> None:
    assert (
        post_feedback(client, scenario["alice_attendance"], target="project", rating=5).status_code
        == 401
    )


@pytest.mark.parametrize(
    "body",
    [
        {"target": "project", "rating": 0},
        {"target": "project", "rating": 6},
        {"target": "project", "rating": -1},
        {"target": "project", "rating": 5, "comment": "a" * 2001},
        {"target": "invalid", "rating": 5},
        {"target": "project", "rating": 5, "extra": "x"},
        {"rating": 5},
        {"target": "project"},
    ],
)
def test_post_feedback_validation_422(client: TestClient, scenario, body: dict) -> None:
    sign_in(client, scenario["alice"])

    assert (
        client.post(
            f"/api/attendances/{scenario['alice_attendance']}/feedback", json=body
        ).status_code
        == 422
    )


@pytest.mark.parametrize("attendance_id", ["0", "-1", str(2**63), "abc"])
def test_post_feedback_invalid_attendance_id_422(
    client: TestClient, scenario, attendance_id: str
) -> None:
    sign_in(client, scenario["alice"])

    assert (
        client.post(
            f"/api/attendances/{attendance_id}/feedback", json={"target": "project", "rating": 5}
        ).status_code
        == 422
    )


def test_post_feedback_locks_attendance_row_for_update(client: TestClient, scenario) -> None:
    sign_in(client, scenario["alice"])
    statements: list[str] = []

    def capture(conn, cursor, statement, parameters, context, executemany) -> None:
        statements.append(statement)

    sa_event.listen(engine.sync_engine, "before_cursor_execute", capture)
    try:
        res = post_feedback(client, scenario["alice_attendance"], target="project", rating=5)
        assert res.status_code == 201
    finally:
        sa_event.remove(engine.sync_engine, "before_cursor_execute", capture)

    assert any("FROM attendances" in s and "FOR UPDATE" in s for s in statements)


def test_post_feedback_maps_unique_integrity_error_to_409(
    client: TestClient, scenario, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.services import feedbacks as feedbacks_service

    class FakeOrig:
        class FakeCause:
            constraint_name = feedbacks_service.UNIQUE_FEEDBACK_CONSTRAINT

        __cause__ = FakeCause()

    orig_commit = AsyncSession.commit

    async def fail_once(self) -> None:
        raise IntegrityError("INSERT", {}, FakeOrig())

    monkeypatch.setattr(AsyncSession, "commit", fail_once)
    sign_in(client, scenario["alice"])

    res = post_feedback(client, scenario["alice_attendance"], target="project", rating=5)

    monkeypatch.setattr(AsyncSession, "commit", orig_commit)
    assert res.status_code == 409


# =====================================================================
# GET /api/projects/{project_id}/feedbacks
# =====================================================================


def test_get_project_feedbacks_public_average_and_pagination(
    client: TestClient, db, scenario, make_user
) -> None:
    carol_id = make_user(first_name="Кароль", last_name="Войтила")
    carol_att = add_attendance(db, scenario["project"], carol_id, hours="2.00")

    sign_in(client, scenario["alice"])
    f1 = post_feedback(
        client, scenario["alice_attendance"], target="project", rating=5, comment="Перший"
    ).json()
    sign_in(client, scenario["bob"])
    f2 = post_feedback(
        client, scenario["bob_attendance"], target="project", rating=4, comment="Другий"
    ).json()
    sign_in(client, carol_id)
    f3 = post_feedback(client, carol_att, target="project", rating=4, comment="Третій").json()

    # Відгук організації про волонтера не повинен потрапити в список проєкту
    sign_in(client, scenario["owner"])
    post_feedback(client, scenario["alice_attendance"], target="volunteer", rating=1)

    # Публічний перегляд без авторизації
    client.cookies.clear()
    page = client.get(f"/api/projects/{scenario['project']}/feedbacks").json()
    assert page["total"] == 3
    assert page["average_rating"] == 4.33
    assert [item["id"] for item in page["items"]] == [f3["id"], f2["id"], f1["id"]]
    # Публічно лише ім'я з ініціалом прізвища: без id, нікнейма й контактів (NF-04)
    assert page["items"][0]["author"] == {"name": "Кароль В."}

    # Пагінація не змінює total і загальний average_rating
    sliced = client.get(
        f"/api/projects/{scenario['project']}/feedbacks", params={"limit": 1, "offset": 1}
    ).json()
    assert sliced["total"] == 3
    assert sliced["average_rating"] == 4.33
    assert [item["id"] for item in sliced["items"]] == [f2["id"]]

    beyond = client.get(
        f"/api/projects/{scenario['project']}/feedbacks", params={"limit": 10, "offset": 10}
    ).json()
    assert beyond == {"average_rating": 4.33, "total": 3, "items": []}


def test_get_project_feedbacks_empty_returns_null_average(client: TestClient, scenario) -> None:
    response = client.get(f"/api/projects/{scenario['project']}/feedbacks")

    assert response.status_code == 200
    assert response.json() == {"average_rating": None, "total": 0, "items": []}


def test_get_project_feedbacks_keeps_anonymised_author(client: TestClient, db, scenario) -> None:
    sign_in(client, scenario["alice"])
    post_feedback(client, scenario["alice_attendance"], target="project", rating=5, comment="Ок")

    async def delete_alice(session) -> None:
        session.expunge_all()
        await session.execute(delete(User).where(User.id == scenario["alice"]))

    db(delete_alice)
    client.cookies.clear()

    response = client.get(f"/api/projects/{scenario['project']}/feedbacks")

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert data["average_rating"] == 5.0
    assert data["items"][0]["author"] is None
    assert data["items"][0]["comment"] == "Ок"


@pytest.mark.parametrize(
    "status",
    [ProjectStatusEnum.draft, ProjectStatusEnum.cancelled, ProjectStatusEnum.hidden],
)
def test_get_project_feedbacks_hides_non_public_projects_from_outsiders(
    client: TestClient, scenario, make_project, status: ProjectStatusEnum
) -> None:
    project_id = make_project(
        scenario["org"],
        status=status,
        published_at=None if status == ProjectStatusEnum.draft else STARTED_AT,
    )

    assert client.get(f"/api/projects/{project_id}/feedbacks").status_code == 404
    sign_in(client, scenario["outsider"])
    assert client.get(f"/api/projects/{project_id}/feedbacks").status_code == 404
    sign_in(client, scenario["member"])
    assert client.get(f"/api/projects/{project_id}/feedbacks").status_code == 200


def test_get_project_feedbacks_of_completed_project_are_public(
    client: TestClient, scenario, make_project
) -> None:
    """Відгуки завершеного проєкту показуються й на сторінці організації (задача 512)."""
    project_id = make_project(
        scenario["org"], status=ProjectStatusEnum.completed, published_at=STARTED_AT
    )

    assert client.get(f"/api/projects/{project_id}/feedbacks").status_code == 200


def test_get_project_feedbacks_treats_invalid_cookie_as_guest(client: TestClient, scenario) -> None:
    client.cookies.set("session", "broken-token", path="/api")

    assert client.get(f"/api/projects/{scenario['project']}/feedbacks").status_code == 200


# =====================================================================
# GET /api/users/{user_id}/feedbacks
# =====================================================================


def test_get_volunteer_feedbacks_for_self_and_approved_org_managers(
    client: TestClient, db, scenario, make_org, make_project
) -> None:
    other_org_id, other_owner_id = make_org(name="Другий фонд")
    other_admin_id = scenario["outsider"]
    add_member(db, other_org_id, other_admin_id, OrgMemberRoleEnum.admin)
    other_project_id = make_project(other_org_id, title="Посадка дерев")
    other_att_id = add_attendance(db, other_project_id, scenario["alice"], hours="4.00")
    add_accepted_request(db, other_org_id, other_project_id, scenario["alice"])

    # Відгук волонтера про проєкт не повинен потрапити у відгуки про волонтера
    sign_in(client, scenario["alice"])
    post_feedback(client, scenario["alice_attendance"], target="project", rating=1)

    sign_in(client, scenario["owner"])
    f1 = post_feedback(
        client, scenario["alice_attendance"], target="volunteer", rating=5, comment="Чудово"
    ).json()
    sign_in(client, other_owner_id)
    f2 = post_feedback(client, other_att_id, target="volunteer", rating=4, comment="Добре").json()

    for viewer_id in (scenario["alice"], other_owner_id, other_admin_id):
        sign_in(client, viewer_id)
        res = client.get(f"/api/users/{scenario['alice']}/feedbacks")
        assert res.status_code == 200
        body = res.json()
        assert body["total"] == 2
        assert body["average_rating"] == 4.5
        assert [item["id"] for item in body["items"]] == [f2["id"], f1["id"]]
        assert body["items"][0]["project"] == {"id": other_project_id, "title": "Посадка дерев"}
        assert body["items"][0]["organization"] == {"id": other_org_id, "name": "Другий фонд"}
        assert body["items"][1]["project"] == {
            "id": scenario["project"],
            "title": "Прибирання парку",
        }
        assert body["items"][1]["organization"] == {
            "id": scenario["org"],
            "name": "Благодійний фонд",
        }

    # Пагінація
    sign_in(client, scenario["alice"])
    paged = client.get(
        f"/api/users/{scenario['alice']}/feedbacks", params={"limit": 1, "offset": 1}
    ).json()
    assert paged["total"] == 2
    assert paged["average_rating"] == 4.5
    assert [item["id"] for item in paged["items"]] == [f1["id"]]


def test_get_volunteer_feedbacks_empty_returns_null_average(client: TestClient, scenario) -> None:
    sign_in(client, scenario["alice"])

    res = client.get(f"/api/users/{scenario['alice']}/feedbacks")

    assert res.status_code == 200
    assert res.json() == {"average_rating": None, "total": 0, "items": []}


@pytest.mark.parametrize(
    "org_status",
    [OrgStatusEnum.pending, OrgStatusEnum.rejected, OrgStatusEnum.blocked],
)
def test_get_volunteer_feedbacks_forbidden_for_unauthorized_without_enumeration(
    client: TestClient, scenario, make_org, org_status: OrgStatusEnum
) -> None:
    _, unapproved_owner = make_org(status=org_status)
    for actor_id in (scenario["bob"], scenario["member"], unapproved_owner):
        sign_in(client, actor_id)
        assert client.get(f"/api/users/{scenario['alice']}/feedbacks").status_code == 403
        # Для неіснуючого user_id теж 403, щоб не перебирати id користувачів
        assert client.get("/api/users/999999/feedbacks").status_code == 403


def test_get_volunteer_feedbacks_unknown_user_403_for_approved_org_manager(
    client: TestClient, scenario
) -> None:
    # Неіснуючий користувач заявок не подавав, тож для організації він як будь-хто сторонній
    sign_in(client, scenario["owner"])

    assert client.get("/api/users/999999/feedbacks").status_code == 403


def test_get_volunteer_feedbacks_requires_auth_and_validates_params(
    client: TestClient, scenario
) -> None:
    assert client.get(f"/api/users/{scenario['alice']}/feedbacks").status_code == 401

    sign_in(client, scenario["alice"])
    assert client.get("/api/users/0/feedbacks").status_code == 422
    assert (
        client.get(f"/api/users/{scenario['alice']}/feedbacks", params={"limit": 101}).status_code
        == 422
    )
    assert (
        client.get(f"/api/users/{scenario['alice']}/feedbacks", params={"offset": -1}).status_code
        == 422
    )


def test_custom_role_permissions_for_feedback_create_and_volunteer_read(
    client: TestClient, db, scenario, make_user
) -> None:
    reviewer_id = make_user()
    editor_only_id = make_user()
    request_reviewer_id = make_user()
    add_custom_member(
        db, scenario["org"], reviewer_id, "Рецензент", OrgPermissionEnum.leave_reviews
    )
    add_custom_member(
        db, scenario["org"], editor_only_id, "Редактор", OrgPermissionEnum.edit_organization
    )
    add_custom_member(
        db, scenario["org"], request_reviewer_id, "Рекрутер", OrgPermissionEnum.review_requests
    )
    add_accepted_request(db, scenario["org"], scenario["project"], scenario["alice"])

    sign_in(client, editor_only_id)
    assert (
        post_feedback(
            client, scenario["alice_attendance"], target="volunteer", rating=5
        ).status_code
        == 403
    )
    assert client.get(f"/api/users/{scenario['alice']}/feedbacks").status_code == 403

    sign_in(client, reviewer_id)
    assert (
        post_feedback(
            client, scenario["alice_attendance"], target="volunteer", rating=5
        ).status_code
        == 201
    )
    assert client.get(f"/api/users/{scenario['alice']}/feedbacks").status_code == 200

    sign_in(client, request_reviewer_id)
    assert client.get(f"/api/users/{scenario['alice']}/feedbacks").status_code == 200
