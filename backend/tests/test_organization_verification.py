"""Верифікація організації: сайт і соцмережі, відмова, повторна подача (задача 509) і
видалення відхиленої організації (issue #130)."""

from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import auth
from app.models import (
    AdminAction,
    City,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    RoleEnum,
    User,
)
from app.notifications import SUPPORT_EMAIL
from app.schemas.organizations import email_domain_matches_website
from tests.conftest import add_org_member, error_type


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
def owner_id(client: TestClient, make_user) -> int:
    user_id = make_user()
    sign_in(client, user_id)
    return user_id


@pytest.fixture
def form(city_id: int) -> dict:
    return {
        "name": "Добрі справи",
        "email": "info@dobri.org.ua",
        "phone": "+380671234567",
        "city_id": city_id,
        "edrpou": "14360570",
        "website": "https://dobri.org.ua",
        "social_links": ["https://facebook.com/dobri", "https://instagram.com/dobri"],
    }


def create(client: TestClient, form: dict, **changes):
    return client.post("/api/organizations", json={**form, **changes})


@pytest.fixture
def organization_id(client: TestClient, form: dict, owner_id: int) -> int:
    response = create(client, form)
    assert response.status_code == 201
    return response.json()["id"]


def update(client: TestClient, organization_id: int, **changes):
    return client.patch(
        "/api/organizations/me", params={"organization_id": organization_id}, json=changes
    )


def resubmit(client: TestClient, organization_id: int):
    return client.post(f"/api/organizations/{organization_id}/resubmit")


def delete_organization(client: TestClient, organization_id: int):
    return client.delete(f"/api/organizations/{organization_id}")


def set_status(db, organization_id: int, new_status: OrgStatusEnum, comment: str | None = None):
    async def change(session) -> None:
        organization = await session.get(Organization, organization_id)
        organization.status = new_status
        organization.review_comment = comment

    db(change)


def stored(db, organization_id: int) -> Organization:
    async def load(session) -> Organization:
        organization = await session.get(Organization, organization_id)
        await session.refresh(organization)
        return organization

    return db(load)


def notifications(db, user_id: int) -> list[Notification]:
    async def load(session) -> list[Notification]:
        result = await session.scalars(
            select(Notification).where(Notification.user_id == user_id).order_by(Notification.id)
        )
        return list(result)

    return db(load)


def error_fields(response) -> set[str]:
    return {error["loc"][-1] for error in response.json()["detail"]}


# --- Сайт і соцмережі ---


def test_links_are_saved_and_returned(client: TestClient, form: dict, organization_id: int) -> None:
    profile = client.get("/api/organizations/me").json()

    assert profile["website"] == form["website"]
    assert profile["social_links"] == form["social_links"]


@pytest.mark.usefixtures("owner_id")
def test_links_are_optional(client: TestClient, form: dict) -> None:
    del form["website"], form["social_links"]

    body = create(client, form).json()

    assert body["website"] is None
    assert body["social_links"] == []


@pytest.mark.usefixtures("owner_id")
def test_empty_website_becomes_null(client: TestClient, form: dict) -> None:
    assert create(client, form, website="  ").json()["website"] is None


@pytest.mark.usefixtures("owner_id")
def test_duplicate_social_links_are_dropped(client: TestClient, form: dict) -> None:
    links = ["https://t.me/dobri", "https://t.me/dobri", "https://x.com/dobri"]

    body = create(client, form, social_links=links).json()

    assert body["social_links"] == ["https://t.me/dobri", "https://x.com/dobri"]


@pytest.mark.usefixtures("owner_id")
@pytest.mark.parametrize(
    "url",
    [
        "dobri.org.ua",
        "ftp://dobri.org.ua",
        "javascript:alert(1)",
        "https://localhost",
        "https://dobri .org.ua",
        "https://[::1",
        "https://" + "a" * 500 + ".ua",
    ],
)
def test_invalid_website_is_rejected(client: TestClient, form: dict, url: str) -> None:
    response = create(client, form, website=url)

    assert response.status_code == 422
    assert error_fields(response) == {"website"}


@pytest.mark.usefixtures("owner_id")
def test_invalid_social_link_is_rejected(client: TestClient, form: dict) -> None:
    response = create(client, form, social_links=["https://t.me/dobri", "not a url"])

    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "social_links", 1]


@pytest.mark.usefixtures("owner_id")
def test_too_many_social_links_are_rejected(client: TestClient, form: dict) -> None:
    links = [f"https://example.com/{n}" for n in range(6)]

    response = create(client, form, social_links=links)

    assert response.status_code == 422
    assert error_fields(response) == {"social_links"}


def test_links_can_be_updated_in_any_status(client: TestClient, db, organization_id: int) -> None:
    set_status(db, organization_id, OrgStatusEnum.approved)

    response = update(
        client, organization_id, website="https://new.org.ua", social_links=["https://t.me/new"]
    )

    assert response.status_code == 200
    assert response.json()["website"] == "https://new.org.ua"
    assert stored(db, organization_id).social_links == ["https://t.me/new"]


def test_links_can_be_cleared(client: TestClient, db, organization_id: int) -> None:
    response = update(client, organization_id, website=None, social_links=[])

    assert response.status_code == 200
    organization = stored(db, organization_id)
    assert organization.website is None
    assert organization.social_links == []


def test_social_links_cannot_be_null(client: TestClient, organization_id: int) -> None:
    response = update(client, organization_id, social_links=None)

    assert response.status_code == 422
    assert error_fields(response) == {"social_links"}


def test_public_page_shows_links(client: TestClient, db, form: dict, organization_id: int) -> None:
    set_status(db, organization_id, OrgStatusEnum.approved)

    body = client.get(f"/api/organizations/{organization_id}").json()

    assert body["website"] == form["website"]
    assert body["social_links"] == form["social_links"]


# --- Назва й ЄДРПОУ після відмови ---


@pytest.mark.parametrize("org_status", [OrgStatusEnum.pending, OrgStatusEnum.approved])
@pytest.mark.parametrize(("field", "value"), [("name", "Інша назва"), ("edrpou", "21133352")])
def test_reviewed_fields_are_locked_unless_rejected(
    client: TestClient, db, organization_id: int, org_status, field: str, value: str
) -> None:
    set_status(db, organization_id, org_status)

    response = update(client, organization_id, **{field: value})

    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == "field_locked"
    assert error_fields(response) == {field}
    assert getattr(stored(db, organization_id), field) != value


def test_unchanged_reviewed_fields_are_accepted(
    client: TestClient, form: dict, organization_id: int
) -> None:
    # Форма редагування може надсилати всі поля, зокрема незмінені назву й ЄДРПОУ
    response = update(
        client, organization_id, name=form["name"], edrpou=form["edrpou"], phone="+380501112233"
    )

    assert response.status_code == 200
    assert response.json()["phone"] == "+380501112233"


def test_rejected_organization_fixes_name_and_edrpou(
    client: TestClient, db, organization_id: int
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Код ЄДРПОУ не збігається з назвою")

    response = update(client, organization_id, name="  Добрі справи UA ", edrpou="21133352")

    assert response.status_code == 200
    organization = stored(db, organization_id)
    assert organization.name == "Добрі справи UA"
    assert organization.edrpou == "21133352"
    # Редагування саме по собі не подає заявку повторно
    assert organization.status == OrgStatusEnum.rejected


@pytest.mark.parametrize("value", [None, ""])
def test_rejected_organization_can_clear_edrpou(
    client: TestClient, db, organization_id: int, value
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")

    assert update(client, organization_id, edrpou=value).status_code == 200
    assert stored(db, organization_id).edrpou is None


def test_rejected_organization_name_cannot_be_null(
    client: TestClient, db, organization_id: int
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")

    response = update(client, organization_id, name=None)

    assert response.status_code == 422
    assert error_fields(response) == {"name"}


def test_rejected_organization_cannot_take_foreign_edrpou(
    client: TestClient, db, form: dict, organization_id: int
) -> None:
    create(client, form, name="Інший фонд", edrpou="21133352")
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")

    response = update(client, organization_id, edrpou="21133352")

    assert response.status_code == 409
    assert error_fields(response) == {"edrpou"}


def test_invalid_edrpou_is_rejected_on_update(client: TestClient, db, organization_id: int) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")

    response = update(client, organization_id, edrpou="12345670")

    assert response.status_code == 422
    assert error_fields(response) == {"edrpou"}


# --- Повторна подача ---


def test_owner_resubmits_rejected_organization(
    client: TestClient, db, organization_id: int
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Немає сайту")

    response = resubmit(client, organization_id)

    assert response.status_code == 200
    assert response.json()["status"] == "pending"
    organization = stored(db, organization_id)
    assert organization.status == OrgStatusEnum.pending
    # Адміністратор бачить, чому заявку відхиляли раніше
    assert organization.review_comment == "Немає сайту"
    # У черзі адмінки — за часом повторної подачі, а не створення
    assert organization.submitted_at > organization.created_at


@pytest.mark.parametrize(
    "org_status", [OrgStatusEnum.pending, OrgStatusEnum.approved, OrgStatusEnum.blocked]
)
def test_only_rejected_organization_can_be_resubmitted(
    client: TestClient, db, organization_id: int, org_status
) -> None:
    set_status(db, organization_id, org_status)

    response = resubmit(client, organization_id)

    assert response.status_code == 409
    assert stored(db, organization_id).status == org_status


@pytest.mark.parametrize("role", [OrgMemberRoleEnum.admin, OrgMemberRoleEnum.member])
def test_only_owner_can_resubmit(
    client: TestClient, db, make_user, organization_id: int, role
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")
    member_id = make_user()

    async def add(session) -> None:
        await add_org_member(session, organization_id, member_id, role)

    db(add)
    sign_in(client, member_id)

    response = resubmit(client, organization_id)

    assert response.status_code == 403
    assert stored(db, organization_id).status == OrgStatusEnum.rejected


def test_stranger_gets_404_on_resubmit(
    client: TestClient, db, make_user, organization_id: int
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")
    sign_in(client, make_user())

    assert resubmit(client, organization_id).status_code == 404
    assert resubmit(client, 999_999_999).status_code == 404


def test_resubmit_requires_sign_in(client: TestClient, organization_id: int) -> None:
    client.cookies.clear()

    assert resubmit(client, organization_id).status_code == 401


# --- Видалення відхиленої організації ---


def rows_of(db, organization_id: int) -> dict[str, int]:
    """Скільки рядків організації лишилося в кожній таблиці."""

    async def count(session) -> dict[str, int]:
        tables = {
            "organizations": (Organization, Organization.id),
            "members": (OrganizationMember, OrganizationMember.organization_id),
            "roles": (OrganizationRole, OrganizationRole.organization_id),
            "projects": (Project, Project.organization_id),
            "notifications": (Notification, Notification.audience_organization_id),
        }
        return {
            name: await session.scalar(
                select(func.count()).select_from(model).where(column == organization_id)
            )
            for name, (model, column) in tables.items()
        }

    return db(count)


def test_owner_deletes_rejected_organization(
    client: TestClient, db, make_user, owner_id: int, organization_id: int
) -> None:
    admin_id = make_user(RoleEnum.admin)
    sign_in(client, admin_id)
    review = client.post(
        f"/api/admin/organizations/{organization_id}/review",
        json={"decision": "rejected", "comment": "Не волонтерська організація"},
    )
    assert review.status_code == 200
    sign_in(client, owner_id)
    # Чернетку несхвалена організація створити може, опублікувати — ні
    draft = client.post(
        "/api/projects",
        json={"title": "Толока", "status": "draft", "organization_id": organization_id},
    )
    assert draft.status_code == 201
    assert rows_of(db, organization_id) == {
        "organizations": 1,
        "members": 1,
        "roles": 3,
        "projects": 1,
        "notifications": 1,
    }

    response = delete_organization(client, organization_id)

    assert response.status_code == 204
    assert rows_of(db, organization_id) == {
        "organizations": 0,
        "members": 0,
        "roles": 0,
        "projects": 0,
        "notifications": 0,
    }
    assert client.get("/api/organizations/me").status_code == 404
    assert client.get("/api/users/me/organizations").json() == []

    # Журнал адміністратора лишається: рішення читається за назвою організації
    async def log(session) -> list[tuple[int | None, str]]:
        rows = await session.execute(
            select(AdminAction.organization_id, AdminAction.object_name).where(
                AdminAction.admin_id == admin_id
            )
        )
        return [tuple(row) for row in rows]

    assert db(log) == [(None, "Добрі справи")]


def test_deleting_organization_removes_draft_covers(
    client: TestClient, db, make_user, owner_id: int, organization_id: int, media_root: Path
) -> None:
    sign_in(client, make_user(RoleEnum.admin))
    client.post(
        f"/api/admin/organizations/{organization_id}/review",
        json={"decision": "rejected", "comment": "Не волонтерська організація"},
    )
    sign_in(client, owner_id)
    draft = client.post(
        "/api/projects",
        json={"title": "Толока", "status": "draft", "organization_id": organization_id},
    )
    cover_key = "projects/cover.webp"
    cover = media_root / cover_key
    cover.parent.mkdir(parents=True)
    cover.write_bytes(b"webp")

    async def set_cover(session) -> None:
        project = await session.get(Project, draft.json()["id"])
        project.cover_key = cover_key

    db(set_cover)

    assert delete_organization(client, organization_id).status_code == 204
    # Інакше обкладинка лишилася б доступною з /media без жодного проєкту
    assert not cover.exists()


def test_deleted_organization_frees_edrpou(
    client: TestClient, db, form: dict, organization_id: int
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")
    assert delete_organization(client, organization_id).status_code == 204

    assert create(client, form).status_code == 201


def test_delete_leaves_owners_other_organizations(
    client: TestClient, db, form: dict, organization_id: int
) -> None:
    other = create(client, form, name="Інші справи", edrpou=None)
    assert other.status_code == 201
    other_id = other.json()["id"]
    set_status(db, other_id, OrgStatusEnum.approved)
    draft = client.post(
        "/api/projects",
        json={"title": "Толока", "status": "draft", "organization_id": other_id},
    )
    assert draft.status_code == 201
    before = rows_of(db, other_id)
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")

    assert delete_organization(client, organization_id).status_code == 204

    assert rows_of(db, other_id) == before
    mine = client.get("/api/users/me/organizations").json()
    assert [organization["id"] for organization in mine] == [other_id]


@pytest.mark.parametrize(
    "org_status", [OrgStatusEnum.pending, OrgStatusEnum.approved, OrgStatusEnum.blocked]
)
def test_only_rejected_organization_can_be_deleted(
    client: TestClient, db, organization_id: int, org_status
) -> None:
    set_status(db, organization_id, org_status)

    response = delete_organization(client, organization_id)

    assert response.status_code == 409
    assert error_type(response) == "organization_not_rejected"
    assert rows_of(db, organization_id)["organizations"] == 1


@pytest.mark.parametrize("role", [OrgMemberRoleEnum.admin, OrgMemberRoleEnum.member])
def test_only_owner_can_delete(
    client: TestClient, db, make_user, organization_id: int, role
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")
    member_id = make_user()

    async def add(session) -> None:
        await add_org_member(session, organization_id, member_id, role)

    db(add)
    sign_in(client, member_id)

    response = delete_organization(client, organization_id)

    assert response.status_code == 403
    assert error_type(response) == "not_organization_owner"
    assert rows_of(db, organization_id)["organizations"] == 1


def test_stranger_gets_404_on_delete(
    client: TestClient, db, make_user, organization_id: int
) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")
    sign_in(client, make_user())

    assert delete_organization(client, organization_id).status_code == 404
    assert delete_organization(client, 999_999_999).status_code == 404
    assert rows_of(db, organization_id)["organizations"] == 1


def test_delete_requires_sign_in(client: TestClient, db, organization_id: int) -> None:
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")
    client.cookies.clear()

    assert delete_organization(client, organization_id).status_code == 401


# --- Сповіщення ---


def test_new_organization_notifies_platform_admins(
    client: TestClient, db, make_user, form: dict
) -> None:
    admin_ids = [make_user(RoleEnum.admin), make_user(RoleEnum.admin)]
    sign_in(client, make_user())

    organization_id = create(client, form).json()["id"]

    for admin_id in admin_ids:
        [notification] = notifications(db, admin_id)
        assert notification.type == NotificationTypeEnum.organization_submitted
        assert form["name"] in notification.message
        assert notification.payload == {"organization_id": organization_id}
        # Адміністраторам платформи — особисто: кабінету організації вони не мають
        assert notification.audience_organization_id is None


def test_failed_creation_notifies_nobody(client: TestClient, db, make_user, form: dict) -> None:
    admin_id = make_user(RoleEnum.admin)
    sign_in(client, make_user())
    create(client, form)

    response = create(client, form, name="Дублікат")

    assert response.status_code == 409
    assert len(notifications(db, admin_id)) == 1


def test_resubmission_notifies_platform_admins(
    client: TestClient, db, make_user, organization_id: int
) -> None:
    admin_id = make_user(RoleEnum.admin)
    set_status(db, organization_id, OrgStatusEnum.rejected, "Причина")

    resubmit(client, organization_id)

    [notification] = notifications(db, admin_id)
    assert notification.type == NotificationTypeEnum.organization_resubmitted
    assert notification.audience_organization_id is None


def test_full_rejection_and_resubmission_cycle(
    client: TestClient, db, make_user, owner_id: int, organization_id: int
) -> None:
    admin_id = make_user(RoleEnum.admin)
    sign_in(client, admin_id)
    review = client.post(
        f"/api/admin/organizations/{organization_id}/review",
        json={"decision": "rejected", "comment": "Назва не збігається з ЄДРПОУ"},
    )
    assert review.status_code == 200

    [rejection] = notifications(db, owner_id)
    assert rejection.type == NotificationTypeEnum.organization_rejected
    assert "Назва не збігається з ЄДРПОУ" in rejection.message
    assert SUPPORT_EMAIL in rejection.message
    assert "до 3 робочих днів" in rejection.message

    sign_in(client, owner_id)
    # Кабінет показує причину, поки організацію відхилено
    profile = client.get("/api/organizations/me").json()
    assert (profile["status"], profile["rejection_reason"]) == (
        "rejected",
        "Назва не збігається з ЄДРПОУ",
    )
    assert update(client, organization_id, name="Добрі справи UA").status_code == 200
    resubmitted = resubmit(client, organization_id)
    assert resubmitted.status_code == 200
    assert (resubmitted.json()["status"], resubmitted.json()["rejection_reason"]) == (
        "pending",
        None,
    )

    sign_in(client, admin_id)
    request = client.get(f"/api/admin/organizations/{organization_id}").json()
    assert request["status"] == "pending"
    assert request["name"] == "Добрі справи UA"
    assert request["review_comment"] == "Назва не збігається з ЄДРПОУ"
    approval = client.post(
        f"/api/admin/organizations/{organization_id}/review", json={"decision": "approved"}
    )
    assert approval.status_code == 200
    assert approval.json()["status"] == "approved"


# --- Адмін-панель ---


def test_admin_sees_links_and_domain_hint(
    client: TestClient, db, make_user, form: dict, organization_id: int
) -> None:
    sign_in(client, make_user(RoleEnum.admin))

    [item] = client.get("/api/admin/organizations").json()["items"]

    assert item["id"] == organization_id
    assert item["website"] == form["website"]
    assert item["social_links"] == form["social_links"]
    assert item["email_domain_matches_website"] is True


@pytest.mark.parametrize(
    ("email", "website", "expected"),
    [
        ("info@dobri.org.ua", None, None),
        ("info@dobri.org.ua", "https://dobri.org.ua/about", True),
        ("info@dobri.org.ua", "https://www.dobri.org.ua", True),
        ("info@DOBRI.org.ua", "http://Dobri.Org.UA:8080", True),
        ("info@kyiv.dobri.org", "https://dobri.org", True),
        ("info@dobri.org", "https://kyiv.dobri.org", True),
        ("dobri@gmail.com", "https://dobri.org.ua", False),
        ("info@notdobri.org", "https://dobri.org", False),
    ],
)
def test_email_domain_matches_website(email: str, website: str | None, expected) -> None:
    assert email_domain_matches_website(email, website) is expected
