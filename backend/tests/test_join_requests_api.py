from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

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
    User,
)
from tests.conftest import add_org_member, error_type, org_member


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def join_url(organization_id: int) -> str:
    return f"/api/organizations/{organization_id}/join-requests"


def status_url(organization_id: int) -> str:
    return f"/api/organizations/{organization_id}/my-request-status"


DASHBOARD_URL = "/api/organizations/me/join-requests"
PAGE_URL = "/api/organizations/me/join-requests/page"


def review_url(request_id: int) -> str:
    return f"/api/join-requests/{request_id}"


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

    def make() -> int:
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
            )
            session.add(user)
            await session.flush()
            return user.id

        return db(create)

    return make


@pytest.fixture
def make_org(db, city_id: int, make_user):
    """Організація з власником; повертає (id організації, id власника)."""
    counter = iter(range(1, 1000))

    def make(status=OrgStatusEnum.approved) -> tuple[int, int]:
        n = next(counter)
        owner_id = make_user()

        async def create(session) -> int:
            org = Organization(
                name=f"Фонд {n}",
                email=f"fund{n}@example.com",
                phone="+380671112233",
                city_id=city_id,
                status=status,
                created_by=owner_id,
            )
            org.members.append(org_member(org, owner_id, OrgMemberRoleEnum.owner))
            session.add(org)
            await session.flush()
            return org.id

        return db(create), owner_id

    return make


def add_member(db, organization_id: int, user_id: int, role: OrgMemberRoleEnum) -> None:
    async def create(session) -> None:
        await add_org_member(session, organization_id, user_id, role)
        await session.flush()

    db(create)


def set_status(db, request_id: int, status: JoinRequestStatusEnum) -> None:
    async def update(session) -> None:
        request = await session.get(JoinRequest, request_id)
        request.status = status

    db(update)


def count_requests(db) -> int:
    async def count(session) -> int:
        return await session.scalar(select(func.count()).select_from(JoinRequest))

    return db(count)


# POST /organizations/{id}/join-requests


def test_create_join_request(client: TestClient, make_org, make_user) -> None:
    org_id, _ = make_org()
    volunteer_id = make_user()
    sign_in(client, volunteer_id)

    response = client.post(join_url(org_id), json={"message": "  Хочу допомагати  "})

    assert response.status_code == 201
    body = response.json()
    assert body["user_id"] == volunteer_id
    assert body["organization_id"] == org_id
    assert body["message"] == "Хочу допомагати"
    assert body["status"] == "pending"
    assert body["reviewed_at"] is None
    assert body["created_at"]


@pytest.mark.parametrize("payload", [{}, {"message": None}, {"message": "   "}])
def test_create_join_request_without_message(client, make_org, make_user, payload) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())

    response = client.post(join_url(org_id), json=payload)

    assert response.status_code == 201
    assert response.json()["message"] is None


@pytest.mark.parametrize(
    "payload",
    [{"message": "x" * 1001}, {"message": 1}, {"status": "accepted"}],
    ids=["too_long", "not_string", "extra_field"],
)
def test_create_join_request_validation(client, make_org, make_user, db, payload) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())

    response = client.post(join_url(org_id), json=payload)

    assert response.status_code == 422
    assert count_requests(db) == 0


def test_create_join_request_requires_auth(client: TestClient, make_org) -> None:
    org_id, _ = make_org()

    assert client.post(join_url(org_id), json={}).status_code == 401


def test_create_join_request_for_deleted_user(client: TestClient, make_org) -> None:
    org_id, _ = make_org()
    sign_in(client, 999_999)

    assert client.post(join_url(org_id), json={}).status_code == 401


@pytest.mark.parametrize(
    "status", [OrgStatusEnum.pending, OrgStatusEnum.rejected, OrgStatusEnum.blocked]
)
def test_cannot_join_unapproved_organization(client, make_org, make_user, db, status) -> None:
    org_id, _ = make_org(status=status)
    sign_in(client, make_user())

    response = client.post(join_url(org_id), json={})

    assert response.status_code == 404
    assert error_type(response) == "organization_not_found"
    assert count_requests(db) == 0


def test_create_join_request_unknown_organization(client, make_user) -> None:
    sign_in(client, make_user())

    assert client.post(join_url(999_999), json={}).status_code == 404


@pytest.mark.parametrize("organization_id", ["0", "-1", str(2**63), "abc"])
def test_create_join_request_invalid_organization_id(client, make_user, organization_id) -> None:
    sign_in(client, make_user())

    assert client.post(join_url(organization_id), json={}).status_code == 422


def test_duplicate_pending_request_conflicts(client, make_org, make_user, db) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())
    assert client.post(join_url(org_id), json={}).status_code == 201

    response = client.post(join_url(org_id), json={"message": "Ще раз"})

    assert response.status_code == 409
    assert error_type(response) == "join_request_already_pending"
    assert count_requests(db) == 1


@pytest.mark.parametrize("status", [JoinRequestStatusEnum.accepted, JoinRequestStatusEnum.rejected])
def test_new_request_allowed_after_review(client, make_org, make_user, db, status) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())
    first = client.post(join_url(org_id), json={}).json()
    set_status(db, first["id"], status)

    assert client.post(join_url(org_id), json={}).status_code == 201


def test_requests_to_different_organizations_do_not_conflict(client, make_org, make_user) -> None:
    first_org, _ = make_org()
    second_org, _ = make_org()
    sign_in(client, make_user())

    assert client.post(join_url(first_org), json={}).status_code == 201
    assert client.post(join_url(second_org), json={}).status_code == 201


def test_member_cannot_join_own_organization(client, make_org, db) -> None:
    org_id, owner_id = make_org()
    sign_in(client, owner_id)

    response = client.post(join_url(org_id), json={})

    assert response.status_code == 409
    assert error_type(response) == "already_organization_member"
    assert count_requests(db) == 0


def test_member_of_other_organization_can_join(client, make_org) -> None:
    # Користувач може належати до кількох організацій
    org_id, _ = make_org()
    _, other_owner_id = make_org()
    sign_in(client, other_owner_id)

    response = client.post(join_url(org_id), json={})

    assert response.status_code == 201
    assert response.json()["organization_id"] == org_id


def test_member_of_this_organization_among_several_cannot_join(client, make_org, db) -> None:
    org_id, _ = make_org()
    _, user_id = make_org()
    # Друга організація користувача, не за замовчуванням
    add_member(db, org_id, user_id, OrgMemberRoleEnum.member)
    sign_in(client, user_id)

    response = client.post(join_url(org_id), json={})

    assert response.status_code == 409
    assert error_type(response) == "already_organization_member"
    assert count_requests(db) == 0


def get_notifications(db, user_id: int) -> list[Notification]:
    async def fetch(session) -> list[Notification]:
        result = await session.scalars(select(Notification).where(Notification.user_id == user_id))
        return list(result)

    return db(fetch)


def test_reviewers_notified_about_new_request(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    admin_id = make_user()
    add_member(db, org_id, admin_id, OrgMemberRoleEnum.admin)
    member_id = make_user()
    add_member(db, org_id, member_id, OrgMemberRoleEnum.member)
    volunteer_id = make_user()
    sign_in(client, volunteer_id)

    client.post(join_url(org_id), json={})

    # Ті, хто може розглянути заявку: власник і адміністратор (право review_requests)
    for reviewer_id in (owner_id, admin_id):
        [notification] = get_notifications(db, reviewer_id)
        assert notification.type is NotificationTypeEnum.join_request_received
        assert notification.audience_organization_id == org_id
        assert "Фонд" in notification.message
        assert notification.is_read is False
    # Учасник без права й волонтер (про власну дію) сповіщень не отримують
    assert get_notifications(db, member_id) == []
    assert get_notifications(db, volunteer_id) == []


def test_no_notification_for_rejected_request(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    sign_in(client, make_user())
    client.post(join_url(org_id), json={})

    assert client.post(join_url(org_id), json={}).status_code == 409

    assert len(get_notifications(db, owner_id)) == 1


# GET /organizations/{id}/my-request-status


def test_my_request_status(client, make_org, make_user) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())
    created = client.post(join_url(org_id), json={"message": "Привіт"}).json()

    response = client.get(status_url(org_id))

    assert response.status_code == 200
    assert response.json() == created


def test_my_request_status_returns_latest(client, make_org, make_user, db) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())
    first = client.post(join_url(org_id), json={}).json()
    set_status(db, first["id"], JoinRequestStatusEnum.rejected)
    second = client.post(join_url(org_id), json={}).json()

    response = client.get(status_url(org_id))

    assert response.json()["id"] == second["id"]
    assert response.json()["status"] == "pending"


def test_my_request_status_shows_review_result(client, make_org, make_user, db) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())
    created = client.post(join_url(org_id), json={}).json()
    set_status(db, created["id"], JoinRequestStatusEnum.rejected)

    assert client.get(status_url(org_id)).json()["status"] == "rejected"


def test_my_request_status_without_request(client, make_org, make_user) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())

    response = client.get(status_url(org_id))

    assert response.status_code == 404
    assert error_type(response) == "join_request_not_found"


def test_my_request_status_ignores_other_users(client, make_org, make_user) -> None:
    org_id, _ = make_org()
    sign_in(client, make_user())
    client.post(join_url(org_id), json={})

    sign_in(client, make_user())

    assert client.get(status_url(org_id)).status_code == 404


def test_my_request_status_requires_auth(client, make_org) -> None:
    org_id, _ = make_org()

    assert client.get(status_url(org_id)).status_code == 401


# GET /organizations/me/join-requests


def test_dashboard_lists_pending_requests(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    other_org, _ = make_org()
    first, second, reviewed, elsewhere = (make_user() for _ in range(4))
    ids = {}
    for user_id, target in ((first, org_id), (second, org_id), (reviewed, org_id)):
        sign_in(client, user_id)
        ids[user_id] = client.post(join_url(target), json={"message": f"m{user_id}"}).json()["id"]
    sign_in(client, elsewhere)
    client.post(join_url(other_org), json={})
    set_status(db, ids[reviewed], JoinRequestStatusEnum.accepted)

    sign_in(client, owner_id)
    response = client.get(DASHBOARD_URL)

    assert response.status_code == 200
    body = response.json()
    # Лише заявки на розгляді до своєї організації, давніші спершу
    assert [item["id"] for item in body] == [ids[first], ids[second]]
    assert body[0]["status"] == "pending"
    assert body[0]["message"] == f"m{first}"
    assert set(body[0]["user"]) == {"id", "first_name", "last_name", "nickname", "city_id"}
    assert body[0]["user"]["id"] == first
    # Контакти волонтера організації до рішення не потрібні
    assert "email" not in body[0]["user"]
    assert "phone" not in body[0]["user"]


def test_dashboard_pagination(client, make_org, make_user) -> None:
    org_id, owner_id = make_org()
    created = []
    for _ in range(3):
        sign_in(client, make_user())
        created.append(client.post(join_url(org_id), json={}).json()["id"])

    sign_in(client, owner_id)
    page = client.get(DASHBOARD_URL, params={"limit": 2, "offset": 1}).json()

    assert [item["id"] for item in page] == created[1:]


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}])
def test_dashboard_pagination_validation(client, make_org, params) -> None:
    _, owner_id = make_org()
    sign_in(client, owner_id)

    assert client.get(DASHBOARD_URL, params=params).status_code == 422


def test_dashboard_empty(client, make_org) -> None:
    _, owner_id = make_org()
    sign_in(client, owner_id)

    response = client.get(DASHBOARD_URL)

    assert response.status_code == 200
    assert response.json() == []


def test_dashboard_admin_can_view(client, make_org, make_user, db) -> None:
    org_id, _ = make_org()
    admin_id = make_user()
    add_member(db, org_id, admin_id, OrgMemberRoleEnum.admin)
    sign_in(client, admin_id)

    assert client.get(DASHBOARD_URL).status_code == 200


def test_dashboard_forbidden_for_member(client, make_org, make_user, db) -> None:
    org_id, _ = make_org()
    member_id = make_user()
    add_member(db, org_id, member_id, OrgMemberRoleEnum.member)
    sign_in(client, member_id)

    response = client.get(DASHBOARD_URL)

    assert response.status_code == 403
    assert error_type(response) == "not_join_request_reviewer"


def test_dashboard_selects_organization(client, make_org, make_user, db) -> None:
    default_org, owner_id = make_org()
    second_org, _ = make_org()
    add_member(db, second_org, owner_id, OrgMemberRoleEnum.owner)
    for target in (default_org, second_org):
        sign_in(client, make_user())
        client.post(join_url(target), json={})
    sign_in(client, owner_id)

    default_page = client.get(DASHBOARD_URL).json()
    second_page = client.get(DASHBOARD_URL, params={"organization_id": second_org}).json()

    # Без параметра — організація за замовчуванням (найдавніша)
    assert [item["organization_id"] for item in default_page] == [default_org]
    assert [item["organization_id"] for item in second_page] == [second_org]


def test_dashboard_role_checked_in_selected_organization(client, make_org, db) -> None:
    _, owner_id = make_org()
    other_org, _ = make_org()
    add_member(db, other_org, owner_id, OrgMemberRoleEnum.member)
    sign_in(client, owner_id)

    # Власник своєї організації, але лише учасник обраної
    response = client.get(DASHBOARD_URL, params={"organization_id": other_org})

    assert response.status_code == 403


def test_dashboard_foreign_organization(client, make_org) -> None:
    _, owner_id = make_org()
    other_org, _ = make_org()
    sign_in(client, owner_id)

    response = client.get(DASHBOARD_URL, params={"organization_id": other_org})

    assert response.status_code == 404
    assert error_type(response) == "not_organization_member"


def test_dashboard_without_organization(client, make_user) -> None:
    sign_in(client, make_user())

    assert client.get(DASHBOARD_URL).status_code == 404


def test_dashboard_requires_auth(client) -> None:
    assert client.get(DASHBOARD_URL).status_code == 401


# GET /organizations/me/join-requests/page


def nickname_of(db, user_id: int) -> str:
    async def read(session) -> str:
        return (await session.get(User, user_id)).nickname

    return db(read)


def submit_requests(client, organization_id: int, user_ids) -> list[int]:
    ids = []
    for user_id in user_ids:
        sign_in(client, user_id)
        ids.append(client.post(join_url(organization_id), json={}).json()["id"])
    return ids


def test_page_lists_pending_by_default(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    other_org, _ = make_org()
    first, second, reviewed = submit_requests(client, org_id, [make_user() for _ in range(3)])
    submit_requests(client, other_org, [make_user()])
    set_status(db, reviewed, JoinRequestStatusEnum.accepted)

    sign_in(client, owner_id)
    response = client.get(PAGE_URL)

    assert response.status_code == 200
    body = response.json()
    # Без фільтра — лише заявки на розгляді до своєї організації, давніші спершу
    assert [item["id"] for item in body["items"]] == [first, second]
    assert body["total"] == 2
    # Лічильники вкладок — по всій організації
    assert body["counts"] == {"pending": 2, "processed": 1}
    assert body["items"][0]["reviewer"] is None
    assert "email" not in body["items"][0]["user"]


def test_page_lists_processed_by_decision_date(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    admin_id = make_user()
    add_member(db, org_id, admin_id, OrgMemberRoleEnum.admin)
    older, newer, pending = submit_requests(client, org_id, [make_user() for _ in range(3)])
    # Новішу заявку розглянули першою, давнішу — потім
    sign_in(client, admin_id)
    client.patch(review_url(newer), json={"status": "rejected"})
    sign_in(client, owner_id)
    client.patch(review_url(older), json={"status": "accepted"})

    newest = client.get(PAGE_URL, params={"status": "processed", "sort": "newest"}).json()
    oldest = client.get(PAGE_URL, params={"status": "processed"}).json()

    # Розглянуті — за датою рішення: щойно схвалена давня заявка перша серед «нових»
    assert [(item["id"], item["status"]) for item in newest["items"]] == [
        (older, "accepted"),
        (newer, "rejected"),
    ]
    assert [item["id"] for item in oldest["items"]] == [newer, older]
    assert newest["total"] == 2
    assert newest["counts"] == {"pending": 1, "processed": 2}
    assert newest["items"][0]["reviewer"] == {
        "id": owner_id,
        "first_name": "Тарас",
        "last_name": "Шевченко",
    }
    assert newest["items"][1]["reviewer"]["id"] == admin_id
    assert newest["items"][0]["reviewed_at"] is not None
    assert pending not in [item["id"] for item in newest["items"]]


def test_page_lists_all_newest_first(client, make_org, make_user) -> None:
    org_id, owner_id = make_org()
    created = submit_requests(client, org_id, [make_user() for _ in range(3)])
    sign_in(client, owner_id)
    client.patch(review_url(created[0]), json={"status": "rejected"})

    body = client.get(PAGE_URL, params={"status": "all", "sort": "newest"}).json()

    # Усі — за датою подачі, хоч одну з них уже розглянуто
    assert [item["id"] for item in body["items"]] == created[::-1]
    assert body["total"] == 3
    assert body["counts"] == {"pending": 2, "processed": 1}


def test_page_search(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    by_name, by_message, by_nickname = (make_user() for _ in range(3))

    async def rename(session) -> None:
        user = await session.get(User, by_name)
        user.last_name = "Коваль_100%"
        return user.first_name

    first_name = db(rename)
    ids = {}
    for user_id, message in (
        (by_name, None),
        (by_message, "Рекомендує пан КОВАЛЬ"),
        (by_nickname, ""),
    ):
        sign_in(client, user_id)
        ids[user_id] = client.post(join_url(org_id), json={"message": message}).json()["id"]

    sign_in(client, owner_id)
    found = client.get(PAGE_URL, params={"search": " коваль "}).json()
    literal = client.get(PAGE_URL, params={"search": "_100%"}).json()
    nickname = client.get(PAGE_URL, params={"search": nickname_of(db, by_nickname).upper()})
    full_name = client.get(PAGE_URL, params={"search": f"{first_name} коваль"}).json()

    # Без урахування регістру, за прізвищем і текстом заявки; лічильники вкладок — без пошуку
    assert [item["id"] for item in found["items"]] == [ids[by_name], ids[by_message]]
    assert found["total"] == 2
    assert found["counts"] == {"pending": 3, "processed": 0}
    # % і _ шукаються буквально
    assert [item["id"] for item in literal["items"]] == [ids[by_name]]
    assert [item["id"] for item in nickname.json()["items"]] == [ids[by_nickname]]
    # Ім'я й прізвище разом, як їх показує список
    assert [item["id"] for item in full_name["items"]] == [ids[by_name]]


def test_page_pagination(client, make_org, make_user) -> None:
    org_id, owner_id = make_org()
    created = submit_requests(client, org_id, [make_user() for _ in range(3)])

    sign_in(client, owner_id)
    page = client.get(PAGE_URL, params={"limit": 2, "offset": 1}).json()

    assert [item["id"] for item in page["items"]] == created[1:]
    # total — усі заявки під фільтром, а не лише на сторінці
    assert page["total"] == 3


@pytest.mark.parametrize(
    "params",
    [
        {"status": "cancelled"},
        {"sort": "random"},
        {"target": "event"},
        {"limit": 101},
        {"search": "x" * 201},
    ],
)
def test_page_validation(client, make_org, params) -> None:
    _, owner_id = make_org()
    sign_in(client, owner_id)

    assert client.get(PAGE_URL, params=params).status_code == 422


def test_page_empty(client, make_org) -> None:
    _, owner_id = make_org()
    sign_in(client, owner_id)

    response = client.get(PAGE_URL)

    assert response.json() == {"items": [], "total": 0, "counts": {"pending": 0, "processed": 0}}


def submit_project_request(
    db,
    organization_id: int,
    user_id: int,
    status: JoinRequestStatusEnum = JoinRequestStatusEnum.pending,
    *,
    project_status: ProjectStatusEnum = ProjectStatusEnum.published,
    starts_in: timedelta = timedelta(days=7),
    title: str = "Толока в парку",
) -> tuple[int, int]:
    """Проєкт організації (за замовчуванням опублікований, через тиждень) з однією заявкою;
    повертає (id проєкту, id заявки)."""

    async def create(session) -> tuple[int, int]:
        starts_at = datetime.now(UTC) + starts_in
        project = Project(
            organization_id=organization_id,
            title=title,
            description="Опис",
            is_online=True,
            capacity=10,
            volunteer_hours=Decimal("2"),
            status=project_status,
            published_at=datetime.now(UTC),
            starts_at=starts_at,
            ends_at=starts_at + timedelta(hours=3),
        )
        session.add(project)
        await session.flush()
        request = JoinRequest(
            user_id=user_id,
            target=JoinRequestTargetEnum.project,
            organization_id=organization_id,
            project_id=project.id,
            status=status,
        )
        session.add(request)
        await session.flush()
        return project.id, request.id

    return db(create)


def test_page_includes_project_requests(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    other_org, _ = make_org()
    [org_request] = submit_requests(client, org_id, [make_user()])
    project_id, project_request = submit_project_request(db, org_id, make_user())
    submit_project_request(db, org_id, make_user(), JoinRequestStatusEnum.accepted)
    # Скасовану волонтером заявку розглядати нічого, а заявки чужої організації не видно
    submit_project_request(db, org_id, make_user(), JoinRequestStatusEnum.cancelled)
    submit_project_request(db, other_org, make_user())

    sign_in(client, owner_id)
    body = client.get(PAGE_URL).json()

    # Без target — заявки й на вступ, і на проєкти організації
    assert [item["id"] for item in body["items"]] == [org_request, project_request]
    assert body["total"] == 2
    assert body["counts"] == {"pending": 2, "processed": 1}
    org_item, project_item = body["items"]
    assert org_item["target"] == "organization"
    assert org_item["project"] is None
    assert project_item["target"] == "project"
    assert project_item["project"] == {"id": project_id, "title": "Толока в парку"}


@pytest.mark.parametrize("target", ["organization", "project"])
def test_page_filters_by_target(client, make_org, make_user, db, target) -> None:
    org_id, owner_id = make_org()
    [org_request] = submit_requests(client, org_id, [make_user()])
    _, project_request = submit_project_request(db, org_id, make_user())
    submit_project_request(db, org_id, make_user(), JoinRequestStatusEnum.rejected)

    sign_in(client, owner_id)
    body = client.get(PAGE_URL, params={"status": "all", "target": target}).json()

    # Лічильники вкладок — лише для обраного виду заявок
    if target == "organization":
        assert [item["id"] for item in body["items"]] == [org_request]
        assert body["counts"] == {"pending": 1, "processed": 0}
    else:
        assert [item["target"] for item in body["items"]] == ["project", "project"]
        assert project_request in [item["id"] for item in body["items"]]
        assert body["counts"] == {"pending": 1, "processed": 1}
    assert body["total"] == len(body["items"])


def test_page_hides_pending_requests_of_closed_projects(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    _, open_request = submit_project_request(db, org_id, make_user())
    # Заявки на розгляді, яких уже не прийняти: проєкт почався чи прихований адміністратором
    submit_project_request(db, org_id, make_user(), starts_in=timedelta(hours=-1))
    submit_project_request(db, org_id, make_user(), project_status=ProjectStatusEnum.hidden)
    # Розглянута заявка на проєкт, що вже почався, лишається серед опрацьованих
    _, accepted = submit_project_request(
        db, org_id, make_user(), JoinRequestStatusEnum.accepted, starts_in=timedelta(hours=-1)
    )

    sign_in(client, owner_id)
    body = client.get(PAGE_URL, params={"status": "all", "sort": "oldest"}).json()

    assert [item["id"] for item in body["items"]] == [open_request, accepted]
    assert body["total"] == 2
    assert body["counts"] == {"pending": 1, "processed": 1}


def test_page_searches_by_project_title(client, make_org, make_user, db) -> None:
    org_id, owner_id = make_org()
    submit_requests(client, org_id, [make_user()])
    _, cleanup = submit_project_request(db, org_id, make_user(), title="Прибирання Дніпра")
    submit_project_request(db, org_id, make_user(), title="Толока в парку")

    sign_in(client, owner_id)
    body = client.get(PAGE_URL, params={"search": "дніпр"}).json()

    assert [item["id"] for item in body["items"]] == [cleanup]
    assert body["total"] == 1


def test_deprecated_dashboard_lists_only_organization_requests(
    client, make_org, make_user, db
) -> None:
    org_id, owner_id = make_org()
    [org_request] = submit_requests(client, org_id, [make_user()])
    submit_project_request(db, org_id, make_user())

    sign_in(client, owner_id)
    body = client.get(DASHBOARD_URL).json()

    assert [item["id"] for item in body] == [org_request]


def test_page_forbidden_for_member(client, make_org, make_user, db) -> None:
    org_id, _ = make_org()
    member_id = make_user()
    add_member(db, org_id, member_id, OrgMemberRoleEnum.member)
    sign_in(client, member_id)

    response = client.get(PAGE_URL)

    assert response.status_code == 403
    assert error_type(response) == "not_join_request_reviewer"


def test_page_foreign_organization(client, make_org) -> None:
    _, owner_id = make_org()
    other_org, _ = make_org()
    sign_in(client, owner_id)

    response = client.get(PAGE_URL, params={"organization_id": other_org})

    assert response.status_code == 404
