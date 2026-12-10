from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import auth
from app.models import (
    City,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationDraft,
    OrganizationMember,
    RoleEnum,
    User,
)
from app.services.organization_drafts import MAX_ORGANIZATION_DRAFTS
from tests.conftest import error_type

DRAFTS = "/api/organizations/drafts"


@pytest.fixture
def city_id(db) -> int:
    async def create(session) -> int:
        city = City(name="Полтава", region="Полтавська")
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
                google_sub=f"draft-google-{n}",
                email=f"draft{n}@example.com",
                first_name="Леся",
                last_name="Українка",
                nickname=f"draft_{n}",
                phone="+380671234567",
                birth_date=date(1991, 2, 25),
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
def user_id(client: TestClient, make_user) -> int:
    user_id = make_user()
    sign_in(client, user_id)
    return user_id


@pytest.fixture
def full(city_id: int) -> dict:
    """Чернетка, заповнена настільки, що її можна подати."""
    return {
        "name": "Світло громади",
        "email": "info@svitlo.org.ua",
        "phone": "+380501112233",
        "city_id": city_id,
        "description": "Генератори й обігрів для громад",
        "edrpou": "21133352",
        "website": "https://svitlo.org.ua",
        "social_links": ["https://facebook.com/svitlo"],
        # Не типова вантажівка: так видно, що подача передає обрану аватарку
        "avatar": "paw",
    }


def create_draft(client: TestClient, **fields) -> dict:
    response = client.post(DRAFTS, json=fields)
    assert response.status_code == 201, response.text
    return response.json()


def submit(client: TestClient, draft_id: int):
    return client.post(f"{DRAFTS}/{draft_id}/submit")


def error_fields(response) -> dict[str, str]:
    return {error["loc"][-1]: error["type"] for error in response.json()["detail"]}


def admin_notifications(db, admin_id: int) -> list[Notification]:
    return list(
        db(
            lambda session: session.scalars(
                select(Notification).where(Notification.user_id == admin_id)
            )
        )
    )


# --- Збереження ---


@pytest.mark.usefixtures("user_id")
def test_draft_needs_only_a_name(client: TestClient) -> None:
    draft = create_draft(client, name="  Світло громади ")

    assert draft["name"] == "Світло громади"
    for field in ("email", "phone", "city_id", "description", "edrpou", "website"):
        assert draft[field] is None
    assert draft["social_links"] == []
    # Аватарка є завжди: без вибору — іконка з макета, як в організації
    assert draft["avatar"] == "truck"
    assert draft["created_at"] and draft["updated_at"]
    assert client.get(DRAFTS).json() == {"items": [draft], "total": 1}
    assert client.get(f"{DRAFTS}/{draft['id']}").json() == draft


@pytest.mark.usefixtures("user_id")
@pytest.mark.parametrize("body", [{}, {"name": "А"}, {"name": None}, {"name": "   "}])
def test_draft_name_is_required(client: TestClient, body: dict) -> None:
    response = client.post(DRAFTS, json=body)

    assert response.status_code == 422
    assert set(error_fields(response)) == {"name"}


@pytest.mark.usefixtures("user_id")
def test_filled_fields_are_normalized_and_empty_ones_become_null(client: TestClient) -> None:
    draft = create_draft(
        client, name="Світло", email="Info@Svitlo.org.ua", phone="050 111 22 33", website=""
    )

    assert draft["email"] == "info@svitlo.org.ua"
    assert draft["phone"] == "+380501112233"
    assert draft["website"] is None


@pytest.mark.usefixtures("user_id")
@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("email", "не пошта", "invalid_email"),
        ("phone", "12345", "invalid_phone"),
        ("edrpou", "14360571", "invalid_edrpou_checksum"),
        ("website", "ftp://svitlo.org.ua", "url_scheme_not_allowed"),
        ("city_id", 999_999_999, "city_not_found"),
        ("avatar", "unicorn", "enum"),
    ],
)
def test_filled_fields_are_checked_at_once(
    client: TestClient, field: str, value: object, code: str
) -> None:
    response = client.post(DRAFTS, json={"name": "Світло", field: value})

    assert response.status_code == 422
    assert error_fields(response) == {field: code}
    assert client.get(DRAFTS).json()["total"] == 0


@pytest.mark.usefixtures("user_id")
def test_unknown_fields_are_rejected(client: TestClient) -> None:
    response = client.post(DRAFTS, json={"name": "Світло", "status": "approved"})

    assert response.status_code == 422


def test_drafts_require_sign_in(client: TestClient) -> None:
    assert client.get(DRAFTS).status_code == 401
    assert client.post(DRAFTS, json={"name": "Світло"}).status_code == 401


def test_session_of_deleted_user_is_rejected(client: TestClient) -> None:
    sign_in(client, 2**63 - 1)

    assert client.post(DRAFTS, json={"name": "Світло"}).status_code == 401


@pytest.mark.usefixtures("user_id")
def test_drafts_are_listed_recently_changed_first(client: TestClient) -> None:
    first = create_draft(client, name="Перша")
    second = create_draft(client, name="Друга")

    page = client.get(DRAFTS, params={"limit": 1}).json()

    # У тесті обидві збережено в одній транзакції, тож час однаковий і вирішує id
    assert page["total"] == 2
    assert [item["id"] for item in page["items"]] == [second["id"]]
    rest = client.get(DRAFTS, params={"limit": 1, "offset": 1}).json()
    assert [item["id"] for item in rest["items"]] == [first["id"]]


# --- Зміна й видалення ---


@pytest.mark.usefixtures("user_id")
def test_update_changes_only_given_fields(client: TestClient, city_id: int) -> None:
    draft = create_draft(client, name="Світло", email="info@svitlo.org.ua")

    response = client.patch(
        f"{DRAFTS}/{draft['id']}", json={"city_id": city_id, "phone": "", "avatar": "leaf"}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Світло"
    assert body["email"] == "info@svitlo.org.ua"
    assert body["avatar"] == "leaf"
    assert body["city_id"] == city_id
    assert body["phone"] is None


@pytest.mark.usefixtures("user_id")
def test_null_clears_a_field_but_not_the_name(client: TestClient) -> None:
    draft = create_draft(client, name="Світло", email="info@svitlo.org.ua", social_links=[])
    path = f"{DRAFTS}/{draft['id']}"

    assert client.patch(path, json={"email": None}).json()["email"] is None
    for field in ("name", "social_links", "avatar"):
        response = client.patch(path, json={field: None})
        assert response.status_code == 422
        assert error_fields(response) == {field: "null_not_allowed"}


@pytest.mark.usefixtures("user_id")
def test_update_checks_values(client: TestClient) -> None:
    draft = create_draft(client, name="Світло")

    response = client.patch(f"{DRAFTS}/{draft['id']}", json={"city_id": 999_999_999})

    assert response.status_code == 422
    assert error_fields(response) == {"city_id": "city_not_found"}


@pytest.mark.usefixtures("user_id")
def test_draft_is_deleted(client: TestClient) -> None:
    draft = create_draft(client, name="Світло")

    assert client.delete(f"{DRAFTS}/{draft['id']}").status_code == 204
    response = client.get(f"{DRAFTS}/{draft['id']}")
    assert response.status_code == 404
    assert error_type(response) == "organization_draft_not_found"
    assert client.delete(f"{DRAFTS}/{draft['id']}").status_code == 404


def test_drafts_of_others_do_not_exist(client: TestClient, make_user, full: dict) -> None:
    sign_in(client, make_user())
    draft = create_draft(client, **full)

    sign_in(client, make_user())
    path = f"{DRAFTS}/{draft['id']}"
    for response in (
        client.get(path),
        client.patch(path, json={"name": "Чуже"}),
        client.delete(path),
        submit(client, draft["id"]),
    ):
        assert response.status_code == 404
        assert error_type(response) == "organization_draft_not_found"
    assert client.get(DRAFTS).json() == {"items": [], "total": 0}


def test_drafts_are_limited_per_user(client: TestClient, make_user) -> None:
    sign_in(client, make_user())
    drafts = [create_draft(client, name=f"Чернетка {n}") for n in range(MAX_ORGANIZATION_DRAFTS)]

    response = client.post(DRAFTS, json={"name": "Зайва"})
    assert response.status_code == 409
    assert error_type(response) == "too_many_organization_drafts"
    assert response.json()["detail"][0]["ctx"] == {"limit": MAX_ORGANIZATION_DRAFTS}
    # Увесь ліміт видно одним запитом списку з типовим розміром сторінки
    assert client.get(DRAFTS).json()["total"] == MAX_ORGANIZATION_DRAFTS
    assert len(client.get(DRAFTS).json()["items"]) == MAX_ORGANIZATION_DRAFTS

    # Видалена чи подана чернетка звільняє місце
    assert client.delete(f"{DRAFTS}/{drafts[0]['id']}").status_code == 204
    create_draft(client, name="Нова")

    # Ліміт — свій у кожного користувача
    sign_in(client, make_user())
    create_draft(client, name="Чужа")


@pytest.mark.usefixtures("user_id")
@pytest.mark.parametrize("draft_id", [0, -1, 2**63])
def test_invalid_draft_id_is_rejected(client: TestClient, draft_id: int) -> None:
    assert client.get(f"{DRAFTS}/{draft_id}").status_code == 422


# --- Чернетка поза організаціями ---


def test_draft_is_not_an_organization(client: TestClient, make_user, db, full: dict) -> None:
    sign_in(client, make_user())
    create_draft(client, **full)

    # Ні членства, ні організації: перемикач і кабінет її не бачать
    assert client.get("/api/users/me/organizations").json() == []
    assert db(lambda session: session.scalar(select(Organization.id))) is None
    # Код ЄДРПОУ чернетка не займає: інший може створити з ним організацію
    sign_in(client, make_user())
    assert client.post("/api/organizations", json=full).status_code == 201


# --- Подача ---


def test_submit_creates_a_pending_organization(
    client: TestClient, db, make_user, full: dict
) -> None:
    admin_id = make_user(RoleEnum.admin)
    owner_id = make_user()
    sign_in(client, owner_id)
    draft = create_draft(client, **full)

    response = submit(client, draft["id"])

    assert response.status_code == 201
    organization = response.json()
    assert organization["status"] == "pending"
    for field, value in full.items():
        assert organization[field] == value
    # Чернетка стала заявкою: її більше немає
    assert client.get(f"{DRAFTS}/{draft['id']}").status_code == 404
    assert db(lambda session: session.get(OrganizationDraft, draft["id"])) is None
    # Як і після POST /api/organizations: автор — власник, адміністраторів сповіщено
    member = db(lambda session: session.get(OrganizationMember, (organization["id"], owner_id)))
    assert member is not None
    [memberships] = client.get("/api/users/me/organizations").json()
    assert (memberships["id"], memberships["role"]) == (organization["id"], "owner")
    [notification] = admin_notifications(db, admin_id)
    assert notification.type == NotificationTypeEnum.organization_submitted
    assert notification.payload == {"organization_id": organization["id"]}


@pytest.mark.usefixtures("user_id")
def test_submit_reports_every_missing_field_at_once(client: TestClient) -> None:
    draft = create_draft(client, name="Світло", description="Опис")

    response = submit(client, draft["id"])

    assert response.status_code == 422
    assert error_fields(response) == {"email": "missing", "phone": "missing", "city_id": "missing"}
    # Як помилки тіла запиту: форма показує їх біля полів
    assert all(error["loc"][0] == "body" for error in response.json()["detail"])
    # Чернетка лишається, щоб дописати
    assert client.get(f"{DRAFTS}/{draft['id']}").status_code == 200


@pytest.mark.usefixtures("user_id")
def test_optional_fields_may_stay_empty_on_submit(client: TestClient, full: dict) -> None:
    for field in ("description", "edrpou", "website", "social_links"):
        del full[field]
    draft = create_draft(client, **full)

    response = submit(client, draft["id"])

    assert response.status_code == 201
    assert response.json()["social_links"] == []


def test_submit_with_taken_edrpou_keeps_the_draft(
    client: TestClient, db, make_user, full: dict
) -> None:
    admin_id = make_user(RoleEnum.admin)
    author_id = make_user()
    sign_in(client, author_id)
    draft = create_draft(client, **full)
    sign_in(client, make_user())
    assert client.post("/api/organizations", json=full).status_code == 201

    sign_in(client, author_id)
    response = submit(client, draft["id"])

    assert response.status_code == 409
    assert error_fields(response) == {"edrpou": "edrpou_taken"}
    assert client.get(f"{DRAFTS}/{draft['id']}").status_code == 200
    # Сповіщення лише про ту, що створилася
    assert len(admin_notifications(db, admin_id)) == 1


@pytest.mark.usefixtures("user_id")
def test_draft_is_submitted_once(client: TestClient, full: dict) -> None:
    draft = create_draft(client, **full)

    assert submit(client, draft["id"]).status_code == 201
    response = submit(client, draft["id"])

    assert response.status_code == 404
    assert error_type(response) == "organization_draft_not_found"
    assert len(client.get("/api/users/me/organizations").json()) == 1
