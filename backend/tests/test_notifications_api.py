from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from app import auth
from app.models import (
    City,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationMember,
    OrgMemberRoleEnum,
    RoleEnum,
    User,
)
from app.notifications import create_notification
from tests.conftest import error_type, org_member

URL = "/api/notifications"
NOW = datetime(2026, 11, 14, 12, 0, tzinfo=UTC)


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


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


def add_notifications(
    db, user_id: int, count: int, *, is_read: bool = False, organization_id: int | None = None
) -> list[int]:
    """Сповіщення з різним часом створення: i-те на i хвилин новіше за попереднє.

    organization_id — для кабінету цієї організації, інакше особисті.
    """

    async def create(session) -> list[int]:
        existing = await session.scalar(
            select(Notification.id).where(Notification.user_id == user_id).limit(1)
        )
        shift = 1000 if existing else 0
        notifications = [
            Notification(
                user_id=user_id,
                type=NotificationTypeEnum.join_request_accepted,
                title=f"Сповіщення {i}",
                message="Текст",
                is_read=is_read,
                audience_organization_id=organization_id,
                created_at=NOW + timedelta(minutes=shift + i),
            )
            for i in range(count)
        ]
        session.add_all(notifications)
        await session.flush()
        return [n.id for n in notifications]

    return db(create)


def is_read(db, notification_id: int) -> bool:
    async def fetch(session) -> bool:
        notification = await session.get(Notification, notification_id, populate_existing=True)
        return notification.is_read

    return db(fetch)


@pytest.fixture
def user_id(make_user) -> int:
    return make_user()


@pytest.fixture
def make_org(db, city_id: int):
    """Організація, учасником якої є user_id (як власник)."""

    def make(user_id: int) -> int:
        async def create(session) -> int:
            organization = Organization(
                name="Добрі справи",
                email="org@example.com",
                phone="+380671234567",
                city_id=city_id,
                created_by=user_id,
            )
            organization.members.append(org_member(organization, user_id, OrgMemberRoleEnum.owner))
            session.add(organization)
            await session.flush()
            return organization.id

        return db(create)

    return make


@pytest.fixture
def other_user_id(make_user) -> int:
    return make_user()


# --- create_notification ---


def test_create_notification_is_saved_with_callers_commit(db, user_id) -> None:
    async def create(session) -> Notification:
        return create_notification(
            session,
            user_id,
            NotificationTypeEnum.hours_credited,
            "Години нараховано",
            "Вам нараховано 3 години.",
        )

    notification = db(create)

    assert notification.id is not None
    assert notification.is_read is False
    assert notification.audience_organization_id is None


def test_create_notification_is_rolled_back_with_caller(db, db_session, user_id) -> None:
    async def create_and_rollback(session) -> list[int]:
        async with session.begin_nested() as savepoint:
            create_notification(
                session, user_id, NotificationTypeEnum.level_up, "Новий рівень", "Вітаємо!"
            )
            await session.flush()
            await savepoint.rollback()
        return list(await session.scalars(select(Notification.id)))

    assert db(create_and_rollback) == []


# --- GET /notifications ---


def test_list_returns_own_notifications_newest_first(client, db, user_id, other_user_id) -> None:
    ids = add_notifications(db, user_id, 3)
    add_notifications(db, other_user_id, 2)
    sign_in(client, user_id)

    response = client.get(URL)

    assert response.status_code == 200
    body = response.json()
    assert [n["id"] for n in body] == ids[::-1]
    assert set(body[0]) == {
        "id",
        "type",
        "title",
        "message",
        "is_read",
        "audience_organization_id",
        "payload",
        "created_at",
    }
    # Ключі payload є завжди, навіть якщо в БД він порожній
    assert body[0]["payload"] == {
        "organization_id": None,
        "project_id": None,
        "join_request_id": None,
        "invitation_id": None,
        "user_id": None,
        "reason": None,
    }
    assert body[0]["type"] == "join_request_accepted"


def test_list_can_be_filtered_to_unread(client, db, user_id) -> None:
    read_ids = add_notifications(db, user_id, 2, is_read=True)
    unread_ids = add_notifications(db, user_id, 2)
    sign_in(client, user_id)

    unread = client.get(URL, params={"unread": "true"}).json()
    everything = client.get(URL).json()

    assert [n["id"] for n in unread] == unread_ids[::-1]
    assert {n["id"] for n in everything} == set(read_ids) | set(unread_ids)


def test_list_is_limited_to_50(client, db, user_id) -> None:
    ids = add_notifications(db, user_id, 55)
    sign_in(client, user_id)

    body = client.get(URL).json()

    assert len(body) == 50
    assert body[0]["id"] == ids[-1]


def test_list_pagination(client, db, user_id) -> None:
    ids = add_notifications(db, user_id, 5)
    sign_in(client, user_id)

    body = client.get(URL, params={"limit": 2, "offset": 1}).json()

    assert [n["id"] for n in body] == [ids[3], ids[2]]


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 51}, {"offset": -1}])
def test_list_pagination_validation(client, user_id, params) -> None:
    sign_in(client, user_id)

    assert client.get(URL, params=params).status_code == 422


def test_list_empty(client, user_id) -> None:
    sign_in(client, user_id)

    assert client.get(URL).json() == []


# --- GET /notifications/unread-count ---


def test_unread_count(client, db, user_id, other_user_id) -> None:
    add_notifications(db, user_id, 3)
    add_notifications(db, user_id, 2, is_read=True)
    add_notifications(db, other_user_id, 4)
    sign_in(client, user_id)

    response = client.get(f"{URL}/unread-count")

    assert response.status_code == 200
    assert response.json() == {"count": 3, "personal": 3, "organizations": []}


def test_unread_count_zero(client, user_id) -> None:
    sign_in(client, user_id)

    assert client.get(f"{URL}/unread-count").json() == {
        "count": 0,
        "personal": 0,
        "organizations": [],
    }


def test_unread_count_by_audience(client, db, user_id, make_org) -> None:
    first_org, second_org = make_org(user_id), make_org(user_id)
    add_notifications(db, user_id, 2)
    add_notifications(db, user_id, 3, organization_id=second_org)
    add_notifications(db, user_id, 1, organization_id=first_org)
    # Прочитані не рахуються, і організація без непрочитаних у списку не з'являється
    add_notifications(db, user_id, 4, organization_id=make_org(user_id), is_read=True)
    sign_in(client, user_id)

    # Один запит на всі кабінети: лічильник у шапці й підказка про інші кабінети
    assert client.get(f"{URL}/unread-count").json() == {
        "count": 6,
        "personal": 2,
        "organizations": [
            {"organization_id": first_org, "count": 1},
            {"organization_id": second_org, "count": 3},
        ],
    }


# --- PATCH /notifications/{id}/read ---


def test_mark_read(client, db, user_id) -> None:
    first, second = add_notifications(db, user_id, 2)
    sign_in(client, user_id)

    response = client.patch(f"{URL}/{first}/read")

    assert response.status_code == 200
    assert response.json()["id"] == first
    assert response.json()["is_read"] is True
    assert is_read(db, first) is True
    assert is_read(db, second) is False
    assert client.get(f"{URL}/unread-count").json()["count"] == 1


def test_mark_read_twice_is_ok(client, db, user_id) -> None:
    [notification_id] = add_notifications(db, user_id, 1)
    sign_in(client, user_id)
    client.patch(f"{URL}/{notification_id}/read")

    response = client.patch(f"{URL}/{notification_id}/read")

    assert response.status_code == 200
    assert response.json()["is_read"] is True


def test_cannot_mark_others_notification(client, db, user_id, other_user_id) -> None:
    [notification_id] = add_notifications(db, other_user_id, 1)
    sign_in(client, user_id)

    response = client.patch(f"{URL}/{notification_id}/read")

    # Як для неіснуючого: чужі сповіщення не видно
    assert response.status_code == 404
    assert error_type(response) == "notification_not_found"
    assert is_read(db, notification_id) is False


def test_mark_unknown_notification(client, user_id) -> None:
    sign_in(client, user_id)

    assert client.patch(f"{URL}/999999/read").status_code == 404


@pytest.mark.parametrize("notification_id", ["0", "-1", str(2**63), "abc"])
def test_mark_read_invalid_id(client, user_id, notification_id) -> None:
    sign_in(client, user_id)

    assert client.patch(f"{URL}/{notification_id}/read").status_code == 422


# --- POST /notifications/read-all ---


def test_read_all(client, db, user_id, other_user_id) -> None:
    ids = add_notifications(db, user_id, 3)
    add_notifications(db, user_id, 1, is_read=True)
    [others] = add_notifications(db, other_user_id, 1)
    sign_in(client, user_id)

    response = client.post(f"{URL}/read-all")

    assert response.status_code == 200
    assert response.json() == {"updated": 3}
    assert all(is_read(db, n) for n in ids)
    # Чужі сповіщення не зачеплено
    assert is_read(db, others) is False


def test_read_all_without_unread(client, user_id) -> None:
    sign_in(client, user_id)

    assert client.post(f"{URL}/read-all").json() == {"updated": 0}


def test_read_all_for_one_organization(client, db, user_id, make_org) -> None:
    organization_id, other_org = make_org(user_id), make_org(user_id)
    org_ids = add_notifications(db, user_id, 2, organization_id=organization_id)
    [other_org_id] = add_notifications(db, user_id, 1, organization_id=other_org)
    [personal_id] = add_notifications(db, user_id, 1)
    sign_in(client, user_id)

    response = client.post(
        f"{URL}/read-all", params={"audience": "organization", "organization_id": organization_id}
    )

    assert response.json() == {"updated": 2}
    assert all(is_read(db, n) for n in org_ids)
    # Інші кабінети не зачеплено
    assert is_read(db, other_org_id) is False
    assert is_read(db, personal_id) is False


def test_read_all_personal(client, db, user_id, make_org) -> None:
    [org_notification] = add_notifications(db, user_id, 1, organization_id=make_org(user_id))
    personal_ids = add_notifications(db, user_id, 2)
    sign_in(client, user_id)

    response = client.post(f"{URL}/read-all", params={"audience": "personal"})

    assert response.json() == {"updated": 2}
    assert all(is_read(db, n) for n in personal_ids)
    assert is_read(db, org_notification) is False


# --- Фільтр за кабінетом (audience) ---


def test_list_filtered_by_audience(client, db, user_id, make_org) -> None:
    organization_id, other_org = make_org(user_id), make_org(user_id)
    personal_ids = add_notifications(db, user_id, 2)
    org_ids = add_notifications(db, user_id, 2, organization_id=organization_id)
    other_ids = add_notifications(db, user_id, 1, organization_id=other_org)
    sign_in(client, user_id)

    def ids(**params) -> list[int]:
        return [n["id"] for n in client.get(URL, params=params).json()]

    assert ids(audience="personal") == personal_ids[::-1]
    assert ids(audience="organization", organization_id=organization_id) == org_ids[::-1]
    # Без фільтра — усі кабінети разом
    assert set(ids()) == set(personal_ids + org_ids + other_ids)
    [body] = client.get(
        URL, params={"audience": "organization", "organization_id": other_org}
    ).json()
    assert body["audience_organization_id"] == other_org


def test_organization_audience_without_id_means_all_my_organizations(
    client, db, user_id, make_org
) -> None:
    first_org, second_org = make_org(user_id), make_org(user_id)
    first_ids = add_notifications(db, user_id, 1, organization_id=first_org)
    second_ids = add_notifications(db, user_id, 1, organization_id=second_org)
    [personal] = add_notifications(db, user_id, 1)
    sign_in(client, user_id)

    body = client.get(URL, params={"audience": "organization"}).json()
    marked = client.post(f"{URL}/read-all", params={"audience": "organization"}).json()

    assert {n["id"] for n in body} == set(first_ids + second_ids)
    assert marked == {"updated": 2}
    assert is_read(db, personal) is False


def leave(db, user_id: int, organization_id: int) -> None:
    """Прибирає членство напряму, без сервісу: так сповіщення кабінету лишаються в БД,
    як буває, коли сповіщення створено паралельно з виходом з організації."""

    async def remove(session) -> None:
        await session.execute(
            delete(OrganizationMember).where(
                OrganizationMember.user_id == user_id,
                OrganizationMember.organization_id == organization_id,
            )
        )

    db(remove)


def test_former_organization_notifications_are_hidden(client, db, user_id, make_org) -> None:
    former, current = make_org(user_id), make_org(user_id)
    [stale] = add_notifications(db, user_id, 1, organization_id=former)
    current_ids = add_notifications(db, user_id, 1, organization_id=current)
    personal_ids = add_notifications(db, user_id, 1)
    leave(db, user_id, former)
    sign_in(client, user_id)

    def ids(**params) -> set[int]:
        return {n["id"] for n in client.get(URL, params=params).json()}

    # Кабінету колишньої організації не відкрити: його сповіщень немає ніде
    assert ids() == set(current_ids + personal_ids)
    assert ids(audience="organization") == set(current_ids)
    assert ids(audience="organization", organization_id=former) == set()
    assert client.get(f"{URL}/unread-count").json() == {
        "count": 2,
        "personal": 1,
        "organizations": [{"organization_id": current, "count": 1}],
    }
    assert client.post(f"{URL}/read-all").json() == {"updated": 2}
    assert is_read(db, stale) is False


def test_audience_filter_combines_with_unread(client, db, user_id, make_org) -> None:
    organization_id = make_org(user_id)
    add_notifications(db, user_id, 2, organization_id=organization_id, is_read=True)
    unread_ids = add_notifications(db, user_id, 1, organization_id=organization_id)
    add_notifications(db, user_id, 3)
    sign_in(client, user_id)

    body = client.get(
        URL,
        params={"audience": "organization", "organization_id": organization_id, "unread": "true"},
    ).json()

    assert [n["id"] for n in body] == unread_ids


@pytest.mark.parametrize(
    ("params", "error_type"),
    [
        ({"organization_id": 1}, "extra_forbidden"),
        ({"audience": "personal", "organization_id": 1}, "extra_forbidden"),
    ],
)
@pytest.mark.parametrize(("method", "path"), [("get", URL), ("post", f"{URL}/read-all")])
def test_audience_validation(client, user_id, method, path, params, error_type) -> None:
    sign_in(client, user_id)

    response = client.request(method, path, params=params)

    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert (error["type"], error["loc"]) == (error_type, ["query", "organization_id"])


@pytest.mark.parametrize(
    "params",
    [
        {"audience": "volunteer"},
        {"audience": "organization", "organization_id": 0},
        {"audience": "organization", "organization_id": 2**63},
    ],
)
def test_audience_invalid_values(client, user_id, params) -> None:
    sign_in(client, user_id)

    assert client.get(URL, params=params).status_code == 422


# --- Доступ ---


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", URL),
        ("get", f"{URL}/unread-count"),
        ("patch", f"{URL}/1/read"),
        ("post", f"{URL}/read-all"),
    ],
)
def test_requires_auth(client, method, path) -> None:
    assert client.request(method, path).status_code == 401


# --- Тригер: модерація організації ---


@pytest.fixture
def pending_org(db, make_user, city_id) -> tuple[int, int]:
    creator_id = make_user()

    async def create(session) -> int:
        organization = Organization(
            name="Добрі справи",
            email="org@example.com",
            phone="+380671234567",
            city_id=city_id,
            created_by=creator_id,
        )
        organization.members.append(org_member(organization, creator_id, OrgMemberRoleEnum.owner))
        session.add(organization)
        await session.flush()
        return organization.id

    return db(create), creator_id


def review(client, organization_id: int, **body):
    return client.post(f"/api/admin/organizations/{organization_id}/review", json=body)


def test_creator_notified_on_approval(client, make_user, pending_org) -> None:
    organization_id, creator_id = pending_org
    sign_in(client, make_user(RoleEnum.admin))
    assert review(client, organization_id, decision="approved").status_code == 200

    sign_in(client, creator_id)
    [notification] = client.get(URL).json()

    assert notification["type"] == "organization_approved"
    assert "Добрі справи" in notification["message"]
    assert notification["is_read"] is False
    # Творець — власник: рішення показується в кабінеті організації
    assert notification["audience_organization_id"] == organization_id


def test_creator_notified_on_rejection_with_reason(client, make_user, pending_org) -> None:
    organization_id, creator_id = pending_org
    sign_in(client, make_user(RoleEnum.admin))
    review(client, organization_id, decision="rejected", comment="Невірний ЄДРПОУ")

    sign_in(client, creator_id)
    [notification] = client.get(URL).json()

    assert notification["type"] == "organization_rejected"
    assert "Невірний ЄДРПОУ" in notification["message"]
    assert notification["audience_organization_id"] == organization_id
    assert notification["payload"]["reason"] == "Невірний ЄДРПОУ"


def test_no_notification_when_review_fails(client, db, make_user, pending_org) -> None:
    organization_id, creator_id = pending_org
    sign_in(client, make_user(RoleEnum.admin))
    review(client, organization_id, decision="approved")

    # Повторний розгляд відхиляється, і друге сповіщення не з'являється
    assert review(client, organization_id, decision="rejected", comment="x").status_code == 409

    sign_in(client, creator_id)
    assert len(client.get(URL).json()) == 1


# --- GET /notifications/page ---

PAGE_URL = "/api/notifications/page"


def rename(db, notification_id: int, *, title: str, message: str = "Текст") -> None:
    async def update(session) -> None:
        notification = await session.get(Notification, notification_id)
        notification.title = title
        notification.message = message

    db(update)


def test_page_returns_items_and_total(client, db, user_id, other_user_id) -> None:
    ids = add_notifications(db, user_id, 5)
    add_notifications(db, other_user_id, 2)
    sign_in(client, user_id)

    body = client.get(PAGE_URL, params={"limit": 2, "offset": 1}).json()

    # Нові спершу; total — усі сповіщення під фільтрами, а не лише на сторінці
    assert [n["id"] for n in body["items"]] == [ids[3], ids[2]]
    assert body["total"] == 5


def test_page_sorted_oldest_first(client, db, user_id) -> None:
    ids = add_notifications(db, user_id, 55)
    sign_in(client, user_id)

    body = client.get(PAGE_URL, params={"sort": "oldest", "limit": 3}).json()

    # Справді найстаріші з усіх, а не з першої сотні нових
    assert [n["id"] for n in body["items"]] == ids[:3]
    assert body["total"] == 55


def test_page_search(client, db, user_id, other_user_id) -> None:
    by_title, by_message, other = add_notifications(db, user_id, 3)
    foreign = add_notifications(db, other_user_id, 1)[0]
    rename(db, by_title, title="Заявку на проєкт «Прибирання_100%» схвалено")
    rename(db, by_message, title="Нове", message="Проєкт ПРИБИРАННЯ скасовано")
    rename(db, foreign, title="Прибирання")
    sign_in(client, user_id)

    found = client.get(PAGE_URL, params={"search": " прибирання "}).json()
    literal = client.get(PAGE_URL, params={"search": "_100%"}).json()

    # Без урахування регістру, у заголовку й тексті, лише власні сповіщення
    assert [n["id"] for n in found["items"]] == [by_message, by_title]
    assert found["total"] == 2
    # % і _ шукаються буквально
    assert [n["id"] for n in literal["items"]] == [by_title]
    assert other not in [n["id"] for n in found["items"]]


def test_page_combines_unread_audience_and_search(client, db, user_id, make_org) -> None:
    organization_id = make_org(user_id)
    personal = add_notifications(db, user_id, 1)[0]
    read = add_notifications(db, user_id, 1, is_read=True, organization_id=organization_id)[0]
    unread = add_notifications(db, user_id, 1, organization_id=organization_id)[0]
    for notification_id in (personal, read, unread):
        rename(db, notification_id, title="Нова заявка")
    sign_in(client, user_id)

    body = client.get(
        PAGE_URL,
        params={
            "audience": "organization",
            "organization_id": organization_id,
            "unread": "true",
            "search": "заявка",
        },
    ).json()

    assert [n["id"] for n in body["items"]] == [unread]
    assert body["total"] == 1


@pytest.mark.parametrize(
    "params", [{"limit": 51}, {"offset": -1}, {"sort": "random"}, {"search": "x" * 201}]
)
def test_page_validation(client, user_id, params) -> None:
    sign_in(client, user_id)

    assert client.get(PAGE_URL, params=params).status_code == 422


def test_page_empty(client, user_id) -> None:
    sign_in(client, user_id)

    assert client.get(PAGE_URL).json() == {"items": [], "total": 0}


def test_page_requires_auth(client) -> None:
    assert client.get(PAGE_URL).status_code == 401
