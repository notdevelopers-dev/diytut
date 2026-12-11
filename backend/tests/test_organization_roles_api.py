"""Ролі й права в організації (задача 508): CRUD ролей, призначення ролей і дія прав."""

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
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from app.services.organization_roles import MAX_CUSTOM_ROLES
from tests.conftest import add_org_member, error_type, org_member

ALL_PERMISSIONS = [permission.value for permission in OrgPermissionEnum]
ADMIN_PERMISSIONS = [
    "edit_organization",
    "review_requests",
    "manage_projects",
    "cancel_projects",
    "credit_hours",
    "leave_reviews",
]


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def roles_url(organization_id: int) -> str:
    return f"/api/organizations/{organization_id}/roles"


def role_url(organization_id: int, role_id: int) -> str:
    return f"/api/organizations/{organization_id}/roles/{role_id}"


def member_url(organization_id: int, user_id: int) -> str:
    return f"/api/organizations/{organization_id}/members/{user_id}"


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
                google_sub=f"google-roles-{n}",
                email=f"roles{n}@example.com",
                first_name="Леся",
                last_name="Українка",
                nickname=f"roles_{n}",
                phone="+380671234567",
                birth_date=date(1990, 2, 25),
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
    ids = {name: make_user() for name in ("owner", "admin", "member")}

    async def create(session) -> int:
        organization = Organization(
            name="Фонд ролей",
            email="roles@example.com",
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


def system_role_id(db, organization_id: int, key: OrgMemberRoleEnum) -> int:
    async def fetch(session) -> int:
        return await session.scalar(
            select(OrganizationRole.id).where(
                OrganizationRole.organization_id == organization_id,
                OrganizationRole.system_key == key,
            )
        )

    return db(fetch)


def role_of(db, organization_id: int, user_id: int) -> OrganizationRole:
    async def fetch(session) -> OrganizationRole:
        member = await session.get(
            OrganizationMember, (organization_id, user_id), populate_existing=True
        )
        return await session.get(OrganizationRole, member.role_id)

    return db(fetch)


def create_role(client: TestClient, org: dict[str, int], name: str, permissions: list[str]) -> int:
    sign_in(client, org["owner"])
    response = client.post(roles_url(org["id"]), json={"name": name, "permissions": permissions})
    assert response.status_code == 201, response.json()
    return response.json()["id"]


def give_role(client: TestClient, org: dict[str, int], user_id: int, role_id: int) -> None:
    sign_in(client, org["owner"])
    response = client.patch(member_url(org["id"], user_id), json={"role_id": role_id})
    assert response.status_code == 200, response.json()


def add_user_with_role(
    client: TestClient, db, org: dict[str, int], make_user, permissions: list[str]
) -> int:
    """Новий учасник організації з власною роллю, що має рівно permissions."""
    user_id = make_user()
    db(lambda session: add_org_member(session, org["id"], user_id, OrgMemberRoleEnum.member))
    role_id = create_role(client, org, f"Роль {user_id}", permissions)
    give_role(client, org, user_id, role_id)
    return user_id


# Перелік ролей


def test_any_member_lists_roles_built_in_first(client: TestClient, org) -> None:
    sign_in(client, org["member"])

    response = client.get(roles_url(org["id"]))

    assert response.status_code == 200
    roles = response.json()
    assert [(r["system_key"], r["name"], r["members_count"]) for r in roles] == [
        ("owner", "Власник", 1),
        ("admin", "Адміністратор", 1),
        ("member", "Учасник", 1),
    ]
    # Власник має всі права, хоч у ролі їх і не збережено
    assert roles[0]["permissions"] == ALL_PERMISSIONS
    assert roles[1]["permissions"] == ADMIN_PERMISSIONS
    assert roles[2]["permissions"] == []


def test_roles_hidden_from_outsiders(client: TestClient, org, make_user) -> None:
    assert client.get(roles_url(org["id"])).status_code == 401

    sign_in(client, make_user())
    assert client.get(roles_url(org["id"])).status_code == 404


# Створення ролі


def test_owner_creates_role(client: TestClient, org) -> None:
    sign_in(client, org["owner"])

    response = client.post(
        roles_url(org["id"]),
        json={
            "name": "  Координатор  ",
            # Порядок і повтори в запиті не важливі
            "permissions": ["credit_hours", "review_requests", "credit_hours"],
        },
    )

    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Координатор"
    assert body["system_key"] is None
    assert body["permissions"] == ["review_requests", "credit_hours"]
    assert body["members_count"] == 0
    listed = client.get(roles_url(org["id"])).json()
    assert listed[-1]["id"] == body["id"]


def test_role_with_every_permission_is_accepted_by_db(client: TestClient, org) -> None:
    # CHECK у БД перелічує права з міграції: кожне право моделі має пройти
    role_id = create_role(client, org, "Усе можна", ALL_PERMISSIONS)

    listed = {role["id"]: role for role in client.get(roles_url(org["id"])).json()}
    assert listed[role_id]["permissions"] == ALL_PERMISSIONS


@pytest.mark.parametrize("who", ["admin", "member"])
def test_roles_managed_only_with_assign_roles(client: TestClient, org, who: str) -> None:
    sign_in(client, org[who])

    response = client.post(roles_url(org["id"]), json={"name": "Нова", "permissions": []})

    assert response.status_code == 403
    assert error_type(response) == "not_role_manager"


def test_cannot_grant_permissions_one_does_not_have(client: TestClient, db, org, make_user) -> None:
    manager_id = add_user_with_role(client, db, org, make_user, ["assign_roles", "review_requests"])
    sign_in(client, manager_id)

    too_much = client.post(
        roles_url(org["id"]), json={"name": "Більше", "permissions": ["manage_projects"]}
    )
    within = client.post(
        roles_url(org["id"]), json={"name": "Менше", "permissions": ["review_requests"]}
    )

    assert too_much.status_code == 403
    assert too_much.json()["detail"][0]["type"] == "permission_not_held"
    assert within.status_code == 201


@pytest.mark.parametrize("name", ["Координатор", "КООРДИНАТОР", "учасник"])
def test_role_names_are_unique_ignoring_case(client: TestClient, org, name: str) -> None:
    create_role(client, org, "Координатор", [])

    response = client.post(roles_url(org["id"]), json={"name": name, "permissions": []})

    assert response.status_code == 409
    assert response.json()["detail"][0]["type"] == "role_name_taken"
    assert response.json()["detail"][0]["loc"] == ["body", "name"]


@pytest.mark.parametrize(
    "payload",
    [
        {"name": "", "permissions": []},
        {"name": "x" * 51, "permissions": []},
        {"name": "Роль", "permissions": ["fly"]},
        {"name": "Роль", "permissions": [], "system_key": "owner"},
    ],
)
def test_invalid_role_payload(client: TestClient, org, payload: dict) -> None:
    sign_in(client, org["owner"])

    assert client.post(roles_url(org["id"]), json=payload).status_code == 422


def test_custom_roles_are_limited(client: TestClient, db, org) -> None:
    async def fill(session) -> None:
        session.add_all(
            OrganizationRole(organization_id=org["id"], name=f"Роль {n}", permissions=[])
            for n in range(MAX_CUSTOM_ROLES)
        )

    db(fill)
    sign_in(client, org["owner"])

    response = client.post(roles_url(org["id"]), json={"name": "Зайва", "permissions": []})

    assert response.status_code == 409


def test_roles_cannot_be_managed_in_blocked_organization(client: TestClient, db, org) -> None:
    async def block(session) -> None:
        (await session.get(Organization, org["id"])).status = OrgStatusEnum.blocked

    db(block)
    sign_in(client, org["owner"])

    response = client.post(roles_url(org["id"]), json={"name": "Нова", "permissions": []})

    assert response.status_code == 403
    assert error_type(response) == "organization_blocked"


# Зміна ролі


def test_owner_renames_and_changes_admin_role(client: TestClient, db, org) -> None:
    admin_role = system_role_id(db, org["id"], OrgMemberRoleEnum.admin)
    sign_in(client, org["owner"])

    response = client.patch(
        role_url(org["id"], admin_role),
        json={"name": "Організатор", "permissions": ["manage_projects"]},
    )

    assert response.status_code == 200
    body = response.json()
    assert (body["name"], body["system_key"], body["permissions"], body["members_count"]) == (
        "Організатор",
        "admin",
        ["manage_projects"],
        1,
    )
    # Адміністратор одразу втрачає права, яких у ролі більше немає
    sign_in(client, org["admin"])
    edit = client.patch(
        "/api/organizations/me", params={"organization_id": org["id"]}, json={"description": "x"}
    )
    assert edit.status_code == 403


def test_partial_update_keeps_other_fields(client: TestClient, org) -> None:
    role_id = create_role(client, org, "Координатор", ["review_requests"])

    response = client.patch(role_url(org["id"], role_id), json={"name": "Куратор"})

    assert response.status_code == 200
    assert response.json()["permissions"] == ["review_requests"]


@pytest.mark.parametrize("field", ["name", "permissions"])
def test_role_fields_cannot_be_null(client: TestClient, org, field: str) -> None:
    role_id = create_role(client, org, "Координатор", [])

    response = client.patch(role_url(org["id"], role_id), json={field: None})

    assert response.status_code == 422


def test_owner_role_cannot_be_changed(client: TestClient, db, org) -> None:
    owner_role = system_role_id(db, org["id"], OrgMemberRoleEnum.owner)
    sign_in(client, org["owner"])

    response = client.patch(role_url(org["id"], owner_role), json={"name": "Голова"})

    assert response.status_code == 403
    assert error_type(response) == "owner_role_immutable"


def test_cannot_change_role_with_permissions_one_does_not_have(
    client: TestClient, db, org, make_user
) -> None:
    manager_id = add_user_with_role(client, db, org, make_user, ["assign_roles"])
    admin_role = system_role_id(db, org["id"], OrgMemberRoleEnum.admin)
    sign_in(client, manager_id)

    # У ролі адміністратора є права, яких немає в того, хто її змінює
    response = client.patch(role_url(org["id"], admin_role), json={"permissions": []})

    assert response.status_code == 403
    assert error_type(response) == "role_above_actor"


def test_role_of_other_organization_is_not_found(client: TestClient, db, org, city_id) -> None:
    async def other(session) -> int:
        organization = Organization(
            name="Інший фонд",
            email="other@example.com",
            phone="+380671112233",
            city_id=city_id,
            created_by=org["owner"],
        )
        organization.members.append(org_member(organization, org["owner"], OrgMemberRoleEnum.owner))
        session.add(organization)
        await session.flush()
        return organization.id

    other_id = db(other)
    foreign_role = system_role_id(db, other_id, OrgMemberRoleEnum.member)
    sign_in(client, org["owner"])

    response = client.patch(role_url(org["id"], foreign_role), json={"name": "Чужа"})

    assert response.status_code == 404
    assert client.delete(role_url(org["id"], foreign_role)).status_code == 404
    # І призначити роль іншої організації не можна
    assign = client.patch(member_url(org["id"], org["member"]), json={"role_id": foreign_role})
    assert assign.status_code == 422
    assert assign.json()["detail"][0]["loc"] == ["body", "role_id"]


# Видалення ролі


def test_deleted_role_members_get_base_role(client: TestClient, db, org) -> None:
    role_id = create_role(client, org, "Координатор", ["review_requests"])
    give_role(client, org, org["member"], role_id)
    sign_in(client, org["owner"])

    response = client.delete(role_url(org["id"], role_id))

    assert response.status_code == 204
    role = role_of(db, org["id"], org["member"])
    assert role.system_key is OrgMemberRoleEnum.member
    ids = [r["id"] for r in client.get(roles_url(org["id"])).json()]
    assert role_id not in ids


def test_deleting_role_cannot_grant_base_role_permissions_one_lacks(
    client: TestClient, db, org, make_user
) -> None:
    # Власник розширив базову роль: її учасники отримали б manage_projects
    base_role_id = system_role_id(db, org["id"], OrgMemberRoleEnum.member)
    sign_in(client, org["owner"])
    widened = client.patch(
        role_url(org["id"], base_role_id), json={"permissions": ["manage_projects"]}
    )
    assert widened.status_code == 200
    manager_id = add_user_with_role(client, db, org, make_user, ["assign_roles", "review_requests"])
    own_role_id = role_of(db, org["id"], manager_id).id
    sign_in(client, manager_id)
    unused = client.post(
        roles_url(org["id"]), json={"name": "Без учасників", "permissions": ["review_requests"]}
    )

    response = client.delete(role_url(org["id"], own_role_id))

    assert response.status_code == 403
    assert response.json()["detail"][0]["type"] == "role_above_actor"
    assert role_of(db, org["id"], manager_id).id == own_role_id
    # Роль без учасників нікому прав не додає, тож її видалити можна
    assert client.delete(role_url(org["id"], unused.json()["id"])).status_code == 204


@pytest.mark.parametrize("key", list(OrgMemberRoleEnum))
def test_built_in_roles_cannot_be_deleted(
    client: TestClient, db, org, key: OrgMemberRoleEnum
) -> None:
    role_id = system_role_id(db, org["id"], key)
    sign_in(client, org["owner"])

    response = client.delete(role_url(org["id"], role_id))

    assert response.status_code == 403


# Призначення ролі учаснику


def test_owner_assigns_role_to_member(client: TestClient, db, org) -> None:
    role_id = create_role(client, org, "Координатор", ["review_requests"])
    sign_in(client, org["owner"])

    response = client.patch(member_url(org["id"], org["member"]), json={"role_id": role_id})

    assert response.status_code == 200
    body = response.json()
    assert body["user_id"] == org["member"]
    assert body["joined_at"]
    assert (body["role"], body["role_id"], body["role_name"], body["permissions"]) == (
        None,
        role_id,
        "Координатор",
        ["review_requests"],
    )
    # Профіль організації для учасника показує його нову роль і права
    sign_in(client, org["member"])
    profile = client.get("/api/organizations/me", params={"organization_id": org["id"]}).json()
    assert (profile["role"], profile["role_name"], profile["permissions"]) == (
        None,
        "Координатор",
        ["review_requests"],
    )


def test_owner_role_cannot_be_assigned(client: TestClient, db, org) -> None:
    owner_role = system_role_id(db, org["id"], OrgMemberRoleEnum.owner)
    sign_in(client, org["owner"])

    response = client.patch(member_url(org["id"], org["admin"]), json={"role_id": owner_role})

    assert response.status_code == 403
    assert role_of(db, org["id"], org["admin"]).system_key is OrgMemberRoleEnum.admin


def test_owner_keeps_owner_role(client: TestClient, db, org, make_user) -> None:
    member_role = system_role_id(db, org["id"], OrgMemberRoleEnum.member)
    manager_id = add_user_with_role(client, db, org, make_user, ALL_PERMISSIONS)

    # Ні сам власник, ні учасник з усіма правами не змінять роль власника
    for actor in (org["owner"], manager_id):
        sign_in(client, actor)
        response = client.patch(member_url(org["id"], org["owner"]), json={"role_id": member_role})
        assert response.status_code == 403
        assert error_type(response) == "owner_membership_immutable"
    assert role_of(db, org["id"], org["owner"]).is_owner


def test_cannot_demote_member_with_more_permissions(client: TestClient, db, org, make_user) -> None:
    manager_id = add_user_with_role(client, db, org, make_user, ["assign_roles", "review_requests"])
    member_role = system_role_id(db, org["id"], OrgMemberRoleEnum.member)
    admin_role = system_role_id(db, org["id"], OrgMemberRoleEnum.admin)
    sign_in(client, manager_id)

    demote_admin = client.patch(member_url(org["id"], org["admin"]), json={"role_id": member_role})
    promote_member = client.patch(
        member_url(org["id"], org["member"]), json={"role_id": admin_role}
    )

    assert demote_admin.status_code == 403
    assert promote_member.status_code == 403


def test_assigning_role_to_non_member(client: TestClient, db, org, make_user) -> None:
    member_role = system_role_id(db, org["id"], OrgMemberRoleEnum.member)
    sign_in(client, org["owner"])

    response = client.patch(member_url(org["id"], make_user()), json={"role_id": member_role})

    assert response.status_code == 404
    assert error_type(response) == "member_not_found"


def test_member_cannot_assign_roles(client: TestClient, db, org) -> None:
    admin_role = system_role_id(db, org["id"], OrgMemberRoleEnum.admin)
    sign_in(client, org["member"])

    response = client.patch(member_url(org["id"], org["member"]), json={"role_id": admin_role})

    assert response.status_code == 403
    assert role_of(db, org["id"], org["member"]).system_key is OrgMemberRoleEnum.member


# Права діють на ендпоінти організації й проєктів


def test_custom_role_with_manage_projects_creates_projects(
    client: TestClient, db, org, make_user
) -> None:
    projects_id = add_user_with_role(client, db, org, make_user, ["manage_projects"])
    other_id = add_user_with_role(client, db, org, make_user, ["review_requests"])
    payload = {"organization_id": org["id"], "title": "Толока", "status": "draft"}

    sign_in(client, projects_id)
    allowed = client.post("/api/projects", json=payload)
    sign_in(client, other_id)
    denied = client.post("/api/projects", json=payload)

    assert allowed.status_code == 201
    assert denied.status_code == 403


def test_review_requests_permission_opens_join_requests(
    client: TestClient, db, org, make_user
) -> None:
    reviewer_id = add_user_with_role(client, db, org, make_user, ["review_requests"])
    projects_id = add_user_with_role(client, db, org, make_user, ["manage_projects"])
    params = {"organization_id": org["id"]}

    sign_in(client, reviewer_id)
    allowed = client.get("/api/organizations/me/join-requests", params=params)
    sign_in(client, projects_id)
    denied = client.get("/api/organizations/me/join-requests", params=params)

    assert allowed.status_code == 200
    assert denied.status_code == 403


def test_edit_organization_permission(client: TestClient, db, org, make_user) -> None:
    editor_id = add_user_with_role(client, db, org, make_user, ["edit_organization"])
    params = {"organization_id": org["id"]}

    sign_in(client, editor_id)
    edited = client.patch("/api/organizations/me", params=params, json={"description": "Новий"})
    sign_in(client, org["member"])
    denied = client.patch("/api/organizations/me", params=params, json={"description": "x"})

    assert edited.status_code == 200
    assert edited.json()["description"] == "Новий"
    assert denied.status_code == 403


def test_credit_hours_permission_opens_attendances(client: TestClient, db, org, make_user) -> None:
    hours_id = add_user_with_role(client, db, org, make_user, ["credit_hours"])

    async def create(session) -> int:
        starts_at = datetime.now(UTC) - timedelta(days=2)
        project = Project(
            organization_id=org["id"],
            title="Минула толока",
            description="Опис",
            is_online=True,
            capacity=5,
            volunteer_hours=Decimal("2"),
            status=ProjectStatusEnum.published,
            published_at=starts_at - timedelta(days=7),
            starts_at=starts_at,
            ends_at=starts_at + timedelta(hours=3),
        )
        session.add(project)
        await session.flush()
        return project.id

    project_id = db(create)
    url = f"/api/projects/{project_id}/attendances"

    sign_in(client, hours_id)
    allowed = client.get(url)
    # Право нараховувати години не дає змінювати проєкт
    edit = client.patch(f"/api/projects/{project_id}", json={"title": "Інша"})
    sign_in(client, org["member"])
    denied = client.get(url)

    assert allowed.status_code == 200
    assert edit.status_code == 403
    assert denied.status_code == 403


def test_only_reviewers_are_barred_from_applying_to_own_projects(
    client: TestClient, db, org, make_user
) -> None:
    reviewer_id = add_user_with_role(client, db, org, make_user, ["review_requests"])
    projects_id = add_user_with_role(client, db, org, make_user, ["manage_projects"])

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

    url = f"/api/projects/{db(create)}/join-requests"

    # Той, хто розглядає заявки, прийняв би сам себе; решта учасників подати можуть
    sign_in(client, reviewer_id)
    assert client.post(url, json={}).status_code == 409
    sign_in(client, projects_id)
    assert client.post(url, json={}).status_code == 201


def test_project_request_notifications_follow_permission(
    client: TestClient, db, org, make_user
) -> None:
    reviewer_id = add_user_with_role(client, db, org, make_user, ["review_requests"])
    projects_id = add_user_with_role(client, db, org, make_user, ["manage_projects"])
    volunteer_id = make_user()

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
    sign_in(client, volunteer_id)
    assert client.post(f"/api/projects/{project_id}/join-requests", json={}).status_code == 201

    async def recipients(session) -> set[int]:
        return set(
            await session.scalars(
                select(Notification.user_id).where(
                    Notification.type == NotificationTypeEnum.join_request_received
                )
            )
        )

    notified = db(recipients)
    assert {org["owner"], org["admin"], reviewer_id} <= notified
    assert projects_id not in notified
    assert org["member"] not in notified
