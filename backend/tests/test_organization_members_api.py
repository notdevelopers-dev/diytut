"""Склад організації (задача 505): список учасників, видалення, вихід, роль під час прийняття."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import auth
from app.models import (
    City,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from app.notifications import create_notification
from tests.conftest import add_org_member, error_type, org_member


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def members_url(organization_id: int) -> str:
    return f"/api/organizations/{organization_id}/members"


def member_url(organization_id: int, user_id: int) -> str:
    return f"/api/organizations/{organization_id}/members/{user_id}"


def leave_url(organization_id: int) -> str:
    return f"/api/organizations/{organization_id}/leave"


@pytest.fixture
def city_id(db) -> int:
    async def create(session) -> int:
        city = City(name="Київ", region="Київська")
        session.add(city)
        await session.flush()
        return city.id

    return db(create)


@pytest.fixture
def make_user(db, city_id: int):
    counter = iter(range(1, 1000))

    def make(last_name: str = "Франко", nickname: str | None = None) -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"google-members-{n}",
                email=f"members{n}@example.com",
                first_name="Іван",
                last_name=last_name,
                nickname=nickname or f"members_{n}",
                phone="+380671234567",
                birth_date=date(1990, 8, 27),
                city_id=city_id,
            )
            session.add(user)
            await session.flush()
            return user.id

        return db(create)

    return make


@pytest.fixture
def org(db, city_id: int, make_user) -> dict[str, int]:
    """Схвалена організація з власником, адміністратором і рядовим учасником."""
    ids = {
        "owner": make_user("Власенко", "vlasnyk"),
        "admin": make_user("Адамчук", "admin_a"),
        "member": make_user("Мельник", "melnyk"),
    }

    async def create(session) -> int:
        organization = Organization(
            name="Фонд складу",
            email="team@example.com",
            phone="+380671112233",
            city_id=city_id,
            status=OrgStatusEnum.approved,
            created_by=ids["owner"],
        )
        for name in ids:
            organization.members.append(
                org_member(organization, ids[name], OrgMemberRoleEnum(name))
            )
        session.add(organization)
        await session.flush()
        return organization.id

    return {"id": db(create), **ids}


def role_id(db, organization_id: int, key: OrgMemberRoleEnum) -> int:
    async def fetch(session) -> int:
        return await session.scalar(
            select(OrganizationRole.id).where(
                OrganizationRole.organization_id == organization_id,
                OrganizationRole.system_key == key,
            )
        )

    return db(fetch)


def membership(db, organization_id: int, user_id: int) -> OrganizationMember | None:
    async def fetch(session) -> OrganizationMember | None:
        return await session.get(
            OrganizationMember, (organization_id, user_id), populate_existing=True
        )

    return db(fetch)


def notifications(db, user_id: int, type_: NotificationTypeEnum) -> list[Notification]:
    async def fetch(session) -> list[Notification]:
        result = await session.scalars(
            select(Notification).where(Notification.user_id == user_id, Notification.type == type_)
        )
        return list(result)

    return db(fetch)


def add_notification(db, user_id: int, organization_id: int | None) -> int:
    """Сповіщення для кабінету organization_id (None — особисте)."""

    async def create(session) -> int:
        notification = create_notification(
            session,
            user_id,
            NotificationTypeEnum.join_request_received,
            "Нова заявка",
            "Текст",
            audience_organization_id=organization_id,
        )
        await session.flush()
        return notification.id

    return db(create)


def notification_ids(db, user_id: int) -> set[int]:
    async def fetch(session) -> set[int]:
        return set(
            await session.scalars(select(Notification.id).where(Notification.user_id == user_id))
        )

    return db(fetch)


def create_role(client: TestClient, org: dict[str, int], name: str, permissions: list[str]) -> int:
    sign_in(client, org["owner"])
    response = client.post(
        f"/api/organizations/{org['id']}/roles", json={"name": name, "permissions": permissions}
    )
    assert response.status_code == 201, response.json()
    return response.json()["id"]


def add_user_with_role(
    client: TestClient, db, org: dict[str, int], make_user, permissions: list[str]
) -> int:
    user_id = make_user()
    db(lambda session: add_org_member(session, org["id"], user_id, OrgMemberRoleEnum.member))
    new_role = create_role(client, org, f"Роль {user_id}", permissions)
    sign_in(client, org["owner"])
    response = client.patch(member_url(org["id"], user_id), json={"role_id": new_role})
    assert response.status_code == 200, response.json()
    return user_id


# Список учасників


def test_any_member_lists_members_without_contacts(client: TestClient, org) -> None:
    sign_in(client, org["member"])

    response = client.get(members_url(org["id"]))

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 3
    items = body["items"]
    assert [item["user_id"] for item in items] == [org["owner"], org["admin"], org["member"]]
    assert [(item["role"], item["role_name"]) for item in items] == [
        ("owner", "Власник"),
        ("admin", "Адміністратор"),
        ("member", "Учасник"),
    ]
    owner = items[0]
    assert owner["joined_at"]
    assert owner["user"]["nickname"] == "vlasnyk"
    assert "email" not in owner["user"] and "phone" not in owner["user"]


# Повне ім'я — в будь-якому порядку, як його показує список
@pytest.mark.parametrize("search", ["мельник", "MELNYK", "мель", "Іван Мельник", "мельник іван"])
def test_members_search(client: TestClient, org, search: str) -> None:
    sign_in(client, org["owner"])

    body = client.get(members_url(org["id"]), params={"search": search}).json()

    assert body["total"] == 1
    assert [item["user_id"] for item in body["items"]] == [org["member"]]


def test_members_search_escapes_wildcards(client: TestClient, org) -> None:
    sign_in(client, org["owner"])

    body = client.get(members_url(org["id"]), params={"search": "%"}).json()

    assert body == {"items": [], "total": 0}


def test_members_pagination(client: TestClient, org) -> None:
    sign_in(client, org["owner"])

    body = client.get(members_url(org["id"]), params={"limit": 1, "offset": 1}).json()

    assert body["total"] == 3
    assert [item["user_id"] for item in body["items"]] == [org["admin"]]


def test_members_hidden_from_outsiders(client: TestClient, org, make_user) -> None:
    assert client.get(members_url(org["id"])).status_code == 401
    sign_in(client, make_user())
    assert client.get(members_url(org["id"])).status_code == 404


# Видалення учасника


def test_owner_removes_member(client: TestClient, db, org) -> None:
    sign_in(client, org["owner"])

    response = client.delete(member_url(org["id"], org["member"]))

    assert response.status_code == 204
    assert membership(db, org["id"], org["member"]) is None
    [notification] = notifications(db, org["member"], NotificationTypeEnum.member_removed)
    assert "Фонд складу" in notification.message
    # Кабінету колишньому учаснику вже не відкрити, тож сповіщення особисте
    assert notification.audience_organization_id is None
    # Колишній учасник може знову подати заявку на вступ
    sign_in(client, org["member"])
    rejoin = client.post(f"/api/organizations/{org['id']}/join-requests", json={})
    assert rejoin.status_code == 201


def test_removed_member_loses_organization_notifications(client: TestClient, db, org) -> None:
    add_notification(db, org["member"], org["id"])
    personal = add_notification(db, org["member"], None)
    owners = add_notification(db, org["owner"], org["id"])
    sign_in(client, org["owner"])

    client.delete(member_url(org["id"], org["member"]))

    # Кабінету вже не відкрити, тож його сповіщення ніде б не показалися; особисті лишаються
    [removed] = notifications(db, org["member"], NotificationTypeEnum.member_removed)
    assert notification_ids(db, org["member"]) == {personal, removed.id}
    assert notification_ids(db, org["owner"]) == {owners}


def test_admin_cannot_remove_members_by_default(client: TestClient, db, org) -> None:
    sign_in(client, org["admin"])

    response = client.delete(member_url(org["id"], org["member"]))

    assert response.status_code == 403
    assert error_type(response) == "not_member_manager"
    assert membership(db, org["id"], org["member"]) is not None


def test_owner_cannot_be_removed(client: TestClient, db, org, make_user) -> None:
    manager_id = add_user_with_role(
        client, db, org, make_user, ["manage_members", "assign_roles", "review_requests"]
    )
    sign_in(client, manager_id)

    response = client.delete(member_url(org["id"], org["owner"]))

    assert response.status_code == 403
    assert error_type(response) == "owner_cannot_be_removed"


def test_cannot_remove_member_with_more_permissions(client: TestClient, db, org, make_user) -> None:
    manager_id = add_user_with_role(client, db, org, make_user, ["manage_members"])
    sign_in(client, manager_id)

    above = client.delete(member_url(org["id"], org["admin"]))
    within = client.delete(member_url(org["id"], org["member"]))

    assert above.status_code == 403
    assert within.status_code == 204


def test_removing_non_member(client: TestClient, org, make_user) -> None:
    sign_in(client, org["owner"])

    response = client.delete(member_url(org["id"], make_user()))

    assert response.status_code == 404


def test_members_cannot_be_removed_in_blocked_organization(client: TestClient, db, org) -> None:
    async def block(session) -> None:
        (await session.get(Organization, org["id"])).status = OrgStatusEnum.blocked

    db(block)
    sign_in(client, org["owner"])

    response = client.delete(member_url(org["id"], org["member"]))

    assert response.status_code == 403
    assert membership(db, org["id"], org["member"]) is not None


# Вихід з організації


@pytest.mark.parametrize("who", ["admin", "member"])
def test_member_leaves(client: TestClient, db, org, who: str) -> None:
    sign_in(client, org[who])

    response = client.post(leave_url(org["id"]))

    assert response.status_code == 204
    assert membership(db, org["id"], org[who]) is None


def test_leaving_drops_organization_notifications(client: TestClient, db, org) -> None:
    add_notification(db, org["member"], org["id"])
    personal = add_notification(db, org["member"], None)
    sign_in(client, org["member"])

    client.post(leave_url(org["id"]))

    assert notification_ids(db, org["member"]) == {personal}


def test_owner_cannot_leave(client: TestClient, db, org) -> None:
    sign_in(client, org["owner"])

    response = client.post(leave_url(org["id"]))

    assert response.status_code == 403
    assert error_type(response) == "owner_cannot_leave"
    assert membership(db, org["id"], org["owner"]) is not None


def test_non_member_cannot_leave(client: TestClient, org, make_user) -> None:
    sign_in(client, make_user())

    assert client.post(leave_url(org["id"])).status_code == 404


def test_member_can_leave_blocked_organization(client: TestClient, db, org) -> None:
    async def block(session) -> None:
        (await session.get(Organization, org["id"])).status = OrgStatusEnum.blocked

    db(block)
    sign_in(client, org["member"])

    assert client.post(leave_url(org["id"])).status_code == 204


# Сповіщення про зміну ролі


def test_assigned_role_is_notified(client: TestClient, db, org) -> None:
    new_role = create_role(client, org, "Координатор", ["review_requests"])
    sign_in(client, org["owner"])

    client.patch(member_url(org["id"], org["member"]), json={"role_id": new_role})

    [notification] = notifications(db, org["member"], NotificationTypeEnum.member_role_changed)
    assert "«Координатор»" in notification.message
    assert notification.audience_organization_id == org["id"]


def test_own_role_change_is_not_notified(client: TestClient, db, org, make_user) -> None:
    manager_id = add_user_with_role(client, db, org, make_user, ["assign_roles"])
    member_role = role_id(db, org["id"], OrgMemberRoleEnum.member)
    before = len(notifications(db, manager_id, NotificationTypeEnum.member_role_changed))
    sign_in(client, manager_id)

    response = client.patch(member_url(org["id"], manager_id), json={"role_id": member_role})

    assert response.status_code == 200
    after = notifications(db, manager_id, NotificationTypeEnum.member_role_changed)
    assert len(after) == before


def test_members_of_deleted_role_are_notified(client: TestClient, db, org) -> None:
    new_role = create_role(client, org, "Координатор", [])
    sign_in(client, org["owner"])
    client.patch(member_url(org["id"], org["member"]), json={"role_id": new_role})

    assert client.delete(f"/api/organizations/{org['id']}/roles/{new_role}").status_code == 204

    changes = notifications(db, org["member"], NotificationTypeEnum.member_role_changed)
    assert len(changes) == 2
    assert any("«Учасник»" in notification.message for notification in changes)


# Роль під час прийняття заявки на вступ


@pytest.fixture
def join_request(client: TestClient, org, make_user) -> dict[str, int]:
    volunteer_id = make_user()
    sign_in(client, volunteer_id)
    response = client.post(f"/api/organizations/{org['id']}/join-requests", json={})
    assert response.status_code == 201
    return {"id": response.json()["id"], "volunteer": volunteer_id}


def review(client: TestClient, request_id: int, **body) -> object:
    return client.patch(f"/api/join-requests/{request_id}", json={"status": "accepted"} | body)


def role_of(db, organization_id: int, user_id: int) -> OrganizationRole:
    async def fetch(session) -> OrganizationRole:
        member = await session.get(
            OrganizationMember, (organization_id, user_id), populate_existing=True
        )
        return await session.get(OrganizationRole, member.role_id)

    return db(fetch)


def test_accept_without_role_gives_base_role(client: TestClient, db, org, join_request) -> None:
    sign_in(client, org["admin"])

    assert review(client, join_request["id"]).status_code == 200

    assert role_of(db, org["id"], join_request["volunteer"]).system_key is OrgMemberRoleEnum.member


def test_owner_accepts_with_role(client: TestClient, db, org, join_request) -> None:
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    sign_in(client, org["owner"])

    response = review(client, join_request["id"], role_id=admin_role)

    assert response.status_code == 200
    assert role_of(db, org["id"], join_request["volunteer"]).system_key is OrgMemberRoleEnum.admin


def test_reviewer_without_assign_roles_gives_only_base_role(
    client: TestClient, db, org, join_request
) -> None:
    base_role = role_id(db, org["id"], OrgMemberRoleEnum.member)
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    sign_in(client, org["admin"])

    denied = review(client, join_request["id"], role_id=admin_role)
    assert denied.status_code == 403
    assert membership(db, org["id"], join_request["volunteer"]) is None

    assert review(client, join_request["id"], role_id=base_role).status_code == 200


def test_explicit_base_role_is_same_as_default(client: TestClient, db, org, join_request) -> None:
    base_role = role_id(db, org["id"], OrgMemberRoleEnum.member)
    # Права базової ролі може розширити власник; явна базова роль не вимагає більше, ніж
    # прийняття без role_id
    sign_in(client, org["owner"])
    client.patch(
        f"/api/organizations/{org['id']}/roles/{base_role}",
        json={"permissions": ["manage_members"]},
    )
    sign_in(client, org["admin"])

    response = review(client, join_request["id"], role_id=base_role)

    assert response.status_code == 200
    assert role_of(db, org["id"], join_request["volunteer"]).id == base_role


def test_reviewer_without_assign_roles_learns_nothing_about_roles(
    client: TestClient, org, join_request
) -> None:
    sign_in(client, org["admin"])

    response = review(client, join_request["id"], role_id=2**62)

    assert response.status_code == 403


def test_accept_cannot_give_role_above_reviewer(
    client: TestClient, db, org, make_user, join_request
) -> None:
    manager_id = add_user_with_role(client, db, org, make_user, ["review_requests", "assign_roles"])
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    sign_in(client, manager_id)

    response = review(client, join_request["id"], role_id=admin_role)

    assert response.status_code == 403
    assert error_type(response) == "role_above_actor"


def test_accept_with_owner_or_unknown_role(client: TestClient, db, org, join_request) -> None:
    owner_role = role_id(db, org["id"], OrgMemberRoleEnum.owner)
    sign_in(client, org["owner"])

    assert review(client, join_request["id"], role_id=owner_role).status_code == 403
    unknown = review(client, join_request["id"], role_id=2**62)
    assert unknown.status_code == 422
    assert unknown.json()["detail"][0]["loc"] == ["body", "role_id"]


def test_role_only_with_acceptance(client: TestClient, db, org, join_request) -> None:
    base_role = role_id(db, org["id"], OrgMemberRoleEnum.member)
    sign_in(client, org["owner"])

    response = client.patch(
        f"/api/join-requests/{join_request['id']}",
        json={"status": "rejected", "role_id": base_role},
    )

    assert response.status_code == 422


def test_role_not_accepted_for_project_requests(client: TestClient, db, org, make_user) -> None:
    async def create(session) -> int:
        starts_at = datetime.now(UTC) + timedelta(days=7)
        project = Project(
            organization_id=org["id"],
            title="Толока",
            description="Опис",
            is_online=True,
            capacity=5,
            volunteer_hours=Decimal("2"),
            status=ProjectStatusEnum.published,
            published_at=datetime.now(UTC),
            starts_at=starts_at,
            ends_at=starts_at + timedelta(hours=3),
        )
        session.add(project)
        await session.flush()
        return project.id

    project_id = db(create)
    sign_in(client, make_user())
    request_id = client.post(f"/api/projects/{project_id}/join-requests", json={}).json()["id"]
    sign_in(client, org["owner"])

    response = review(client, request_id, role_id=role_id(db, org["id"], OrgMemberRoleEnum.member))

    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == "role_not_supported"


# Передача власності


def transfer_url(organization_id: int) -> str:
    return f"/api/organizations/{organization_id}/transfer-ownership"


def test_owner_transfers_ownership(client: TestClient, db, org) -> None:
    sign_in(client, org["owner"])
    response = client.post(transfer_url(org["id"]), json={"user_id": org["member"]})
    assert response.status_code == 200, response.json()
    body = response.json()
    assert body["user_id"] == org["member"]
    assert body["role"] == "owner"

    owner_role = role_id(db, org["id"], OrgMemberRoleEnum.owner)
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    assert membership(db, org["id"], org["member"]).role_id == owner_role
    assert membership(db, org["id"], org["owner"]).role_id == admin_role
    [notification] = notifications(db, org["member"], NotificationTypeEnum.member_role_changed)
    assert notification.audience_organization_id == org["id"]
    assert "«Власник»" in notification.message

    # Колишній власник тепер може вийти, а новий — уже ні
    response = client.post(leave_url(org["id"]))
    assert response.status_code == 204
    sign_in(client, org["member"])
    response = client.post(leave_url(org["id"]))
    assert response.status_code == 403
    assert error_type(response) == "owner_cannot_leave"


def test_only_owner_transfers_ownership(client: TestClient, org) -> None:
    sign_in(client, org["admin"])
    response = client.post(transfer_url(org["id"]), json={"user_id": org["member"]})
    assert response.status_code == 403
    assert error_type(response) == "not_organization_owner"


def test_transfer_ownership_errors(client: TestClient, db, org, make_user) -> None:
    sign_in(client, org["owner"])
    response = client.post(transfer_url(org["id"]), json={"user_id": org["owner"]})
    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == "ownership_transfer_to_self"
    assert response.json()["detail"][0]["loc"] == ["body", "user_id"]

    outsider = make_user()
    response = client.post(transfer_url(org["id"]), json={"user_id": outsider})
    assert response.status_code == 404
    assert error_type(response) == "member_not_found"

    sign_in(client, outsider)
    response = client.post(transfer_url(org["id"]), json={"user_id": org["member"]})
    assert response.status_code == 404

    async def block(session) -> None:
        organization = await session.get(Organization, org["id"])
        organization.status = OrgStatusEnum.blocked

    db(block)
    sign_in(client, org["owner"])
    response = client.post(transfer_url(org["id"]), json={"user_id": org["member"]})
    assert response.status_code == 403
    assert error_type(response) == "organization_blocked"
    assert membership(db, org["id"], org["owner"]).role_id == role_id(
        db, org["id"], OrgMemberRoleEnum.owner
    )
