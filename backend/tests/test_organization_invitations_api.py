"""Запрошення до організації: створення, список, відкликання й відповідь запрошеного."""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import auth
from app.models import (
    City,
    JoinRequest,
    JoinRequestStatusEnum,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationInvitation,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
    User,
)
from tests.conftest import add_org_member, error_type, org_member


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def invitations_url(organization_id: int) -> str:
    return f"/api/organizations/{organization_id}/invitations"


def answer_url(invitation_id: int) -> str:
    return f"/api/invitations/{invitation_id}"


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

    def make(last_name: str = "Франко") -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"google-invitations-{n}",
                # Пошту застосунок зберігає в нижньому регістрі (users.register_user)
                email=f"invited{n}@example.com",
                first_name="Іван",
                last_name=last_name,
                nickname=f"invited_{n}",
                phone="+380671234567",
                birth_date=date(1990, 8, 27),
                city_id=city_id,
            )
            session.add(user)
            await session.flush()
            return user.id

        return db(create)

    return make


def make_org(db, city_id: int, make_user, status: OrgStatusEnum = OrgStatusEnum.approved):
    ids = {
        "owner": make_user("Власенко"),
        "admin": make_user("Адамчук"),
        "member": make_user("Мельник"),
    }

    async def create(session) -> int:
        organization = Organization(
            name="Фонд запрошень",
            email="team@example.com",
            phone="+380671112233",
            city_id=city_id,
            status=status,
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


@pytest.fixture
def org(db, city_id: int, make_user) -> dict[str, int]:
    """Схвалена організація з власником, адміністратором і рядовим учасником."""
    return make_org(db, city_id, make_user)


def user_row(db, user_id: int) -> User:
    return db(lambda session: session.get(User, user_id))


def invite(client: TestClient, org: dict[str, int], login: str, **extra) -> dict:
    sign_in(client, org["owner"])
    response = client.post(invitations_url(org["id"]), json={"login": login, **extra})
    assert response.status_code == 201, response.json()
    return response.json()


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


def role_id(db, organization_id: int, key: OrgMemberRoleEnum) -> int:
    async def fetch(session) -> int:
        return await session.scalar(
            select(OrganizationRole.id).where(
                OrganizationRole.organization_id == organization_id,
                OrganizationRole.system_key == key,
            )
        )

    return db(fetch)


def test_owner_invites_by_email_and_nickname(client: TestClient, db, org, make_user) -> None:
    by_email = make_user()
    by_nick = make_user()
    email = user_row(db, by_email).email

    # Пошта без урахування регістру й з пробілами по краях
    created = invite(client, org, f"  {email.upper()} ")
    assert created["user"]["id"] == by_email
    assert created["organization"] == {"id": org["id"], "name": "Фонд запрошень"}
    assert created["status"] == "pending"
    assert created["role_id"] is None and created["role_name"] is None
    assert "email" not in created["user"]

    nick = user_row(db, by_nick).nickname
    assert invite(client, org, f"@{nick.upper()}")["user"]["id"] == by_nick

    [received] = notifications(db, by_email, NotificationTypeEnum.organization_invitation_received)
    assert received.audience_organization_id is None
    assert received.payload == {"organization_id": org["id"], "invitation_id": created["id"]}

    page = client.get(invitations_url(org["id"])).json()
    assert page["total"] == 2
    assert [item["user"]["id"] for item in page["items"]] == [by_email, by_nick]


def test_invite_errors(client: TestClient, db, org, make_user) -> None:
    sign_in(client, org["owner"])
    url = invitations_url(org["id"])

    response = client.post(url, json={"login": "nobody@example.com"})
    assert response.status_code == 404
    assert response.json()["detail"][0] == {
        "type": "invitee_not_found",
        "loc": ["body", "login"],
        "msg": "No registered user with this email or nickname",
    }

    member_nick = user_row(db, org["member"]).nickname
    response = client.post(url, json={"login": member_nick})
    assert response.status_code == 409
    assert error_type(response) == "invitee_already_member"

    target = make_user()
    nick = user_row(db, target).nickname
    assert client.post(url, json={"login": nick}).status_code == 201
    response = client.post(url, json={"login": nick})
    assert response.status_code == 409
    assert error_type(response) == "invitation_already_pending"

    # Заявку на вступ розглядають, а не дублюють запрошенням
    applicant = make_user()
    sign_in(client, applicant)
    assert client.post(f"/api/organizations/{org['id']}/join-requests", json={}).status_code == 201
    sign_in(client, org["owner"])
    response = client.post(url, json={"login": user_row(db, applicant).nickname})
    assert response.status_code == 409
    assert error_type(response) == "invitee_has_join_request"

    response = client.post(url, json={"login": ""})
    assert response.status_code == 422


def test_invite_requires_manage_members(client: TestClient, db, org, make_user) -> None:
    target = make_user()
    nick = user_row(db, target).nickname
    for user_id in (org["admin"], org["member"]):
        sign_in(client, user_id)
        response = client.post(invitations_url(org["id"]), json={"login": nick})
        assert response.status_code == 403
        assert error_type(response) == "not_member_manager"
        assert client.get(invitations_url(org["id"])).status_code == 403

    # Чужа організація не існує
    sign_in(client, target)
    response = client.post(invitations_url(org["id"]), json={"login": nick})
    assert response.status_code == 404


def test_unapproved_and_blocked_organizations_cannot_invite(
    client: TestClient, db, city_id, make_user
) -> None:
    pending = make_org(db, city_id, make_user, OrgStatusEnum.pending)
    target = make_user()
    nick = user_row(db, target).nickname
    sign_in(client, pending["owner"])
    response = client.post(invitations_url(pending["id"]), json={"login": nick})
    assert response.status_code == 403
    assert error_type(response) == "invitations_require_approval"

    blocked = make_org(db, city_id, make_user, OrgStatusEnum.blocked)
    sign_in(client, blocked["owner"])
    response = client.post(invitations_url(blocked["id"]), json={"login": nick})
    assert response.status_code == 403
    assert error_type(response) == "organization_blocked"


def test_accept_joins_with_chosen_role(client: TestClient, db, org, make_user) -> None:
    target = make_user("Шевченко")
    sign_in(client, org["owner"])
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    created = invite(client, org, user_row(db, target).nickname, role_id=admin_role)
    assert created["role_id"] == admin_role
    assert created["role_name"] == "Адміністратор"

    sign_in(client, target)
    mine = client.get("/api/users/me/invitations").json()
    assert mine["total"] == 1 and mine["items"][0]["id"] == created["id"]
    filtered = client.get("/api/users/me/invitations", params={"organization_id": org["id"] + 1})
    assert filtered.json()["total"] == 0

    response = client.patch(answer_url(created["id"]), json={"status": "accepted"})
    assert response.status_code == 200, response.json()
    assert response.json()["status"] == "accepted"
    assert response.json()["responded_at"] is not None

    joined = membership(db, org["id"], target)
    assert joined is not None and joined.role_id == admin_role
    # Сповіщення про запрошення прибрано, а той, хто запросив, дізнається про відповідь
    assert notifications(db, target, NotificationTypeEnum.organization_invitation_received) == []
    [answer] = notifications(
        db, org["owner"], NotificationTypeEnum.organization_invitation_accepted
    )
    assert answer.audience_organization_id == org["id"]
    assert answer.payload == {
        "organization_id": org["id"],
        "invitation_id": created["id"],
        "user_id": target,
    }
    assert "Іван Шевченко" in answer.message

    assert client.get("/api/users/me/invitations").json()["total"] == 0
    response = client.patch(answer_url(created["id"]), json={"status": "declined"})
    assert response.status_code == 409
    assert error_type(response) == "invitation_already_answered"


def test_decline_and_invite_again(client: TestClient, db, org, make_user) -> None:
    target = make_user()
    nick = user_row(db, target).nickname
    created = invite(client, org, nick)

    sign_in(client, target)
    response = client.patch(answer_url(created["id"]), json={"status": "declined"})
    assert response.status_code == 200
    assert membership(db, org["id"], target) is None
    assert (
        len(notifications(db, org["owner"], NotificationTypeEnum.organization_invitation_declined))
        == 1
    )

    # Після відповіді можна запросити знову
    assert invite(client, org, nick)["id"] != created["id"]


def test_only_invitee_answers(client: TestClient, db, org, make_user) -> None:
    target = make_user()
    created = invite(client, org, user_row(db, target).nickname)
    for user_id in (org["owner"], make_user()):
        sign_in(client, user_id)
        response = client.patch(answer_url(created["id"]), json={"status": "accepted"})
        assert response.status_code == 404
        assert error_type(response) == "invitation_not_found"

    sign_in(client, target)
    response = client.patch(answer_url(created["id"]), json={"status": "pending"})
    assert response.status_code == 422


def add_manager(client: TestClient, db, org, make_user, permissions: list[str]) -> int:
    """Новий учасник із власною роллю «Кадри» з правами permissions; її створює власник."""
    sign_in(client, org["owner"])
    response = client.post(
        f"/api/organizations/{org['id']}/roles", json={"name": "Кадри", "permissions": permissions}
    )
    assert response.status_code == 201, response.json()
    manager = make_user()
    db(lambda session: add_org_member(session, org["id"], manager, OrgMemberRoleEnum.member))
    response = client.patch(
        f"/api/organizations/{org['id']}/members/{manager}", json={"role_id": response.json()["id"]}
    )
    assert response.status_code == 200, response.json()
    return manager


def test_custom_role_needs_assign_roles(client: TestClient, db, org, make_user) -> None:
    manager = add_manager(client, db, org, make_user, ["manage_members"])

    target = make_user()
    nick = user_row(db, target).nickname
    sign_in(client, manager)
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    response = client.post(invitations_url(org["id"]), json={"login": nick, "role_id": admin_role})
    assert response.status_code == 403
    assert error_type(response) == "not_role_manager"

    # Базову роль може дати будь-хто, хто запрошує
    member_role = role_id(db, org["id"], OrgMemberRoleEnum.member)
    response = client.post(invitations_url(org["id"]), json={"login": nick, "role_id": member_role})
    assert response.status_code == 201
    assert response.json()["role_id"] is None

    sign_in(client, org["owner"])
    owner_role = role_id(db, org["id"], OrgMemberRoleEnum.owner)
    response = client.post(
        invitations_url(org["id"]),
        json={"login": user_row(db, make_user()).nickname, "role_id": owner_role},
    )
    assert response.status_code == 403
    assert error_type(response) == "owner_role_immutable"


def test_revoke(client: TestClient, db, org, make_user) -> None:
    target = make_user()
    created = invite(client, org, user_row(db, target).nickname)

    sign_in(client, org["admin"])
    response = client.delete(f"{invitations_url(org['id'])}/{created['id']}")
    assert response.status_code == 403

    sign_in(client, org["owner"])
    response = client.delete(f"{invitations_url(org['id'])}/{created['id']}")
    assert response.status_code == 204
    assert notifications(db, target, NotificationTypeEnum.organization_invitation_received) == []
    assert client.get(invitations_url(org["id"])).json()["total"] == 0
    response = client.delete(f"{invitations_url(org['id'])}/{created['id']}")
    assert response.status_code == 409
    assert error_type(response) == "invitation_already_answered"

    sign_in(client, target)
    response = client.patch(answer_url(created["id"]), json={"status": "accepted"})
    assert response.status_code == 409
    assert membership(db, org["id"], target) is None


def test_revoke_needs_rights_of_invited_role(client: TestClient, db, org, make_user) -> None:
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    as_admin = invite(client, org, user_row(db, make_user()).nickname, role_id=admin_role)
    as_member = invite(client, org, user_row(db, make_user()).nickname)

    # Учасник лише з правом керувати учасниками не видалив би адміністратора, тож і
    # запрошення адміністратора не відкликає; запрошення з базовою роллю — так
    manager = add_manager(client, db, org, make_user, ["manage_members"])
    sign_in(client, manager)
    response = client.delete(f"{invitations_url(org['id'])}/{as_admin['id']}")
    assert response.status_code == 403
    assert error_type(response) == "role_above_actor"
    response = client.delete(f"{invitations_url(org['id'])}/{as_member['id']}")
    assert response.status_code == 204
    assert [item["id"] for item in client.get(invitations_url(org["id"])).json()["items"]] == [
        as_admin["id"]
    ]


def test_role_falls_back_when_owner_transferred_ownership(
    client: TestClient, db, org, make_user
) -> None:
    target = make_user()
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    created = invite(client, org, user_row(db, target).nickname, role_id=admin_role)

    # Колишній власник тепер адміністратор: призначати ролі він уже не може
    sign_in(client, org["owner"])
    response = client.post(
        f"/api/organizations/{org['id']}/transfer-ownership", json={"user_id": org["member"]}
    )
    assert response.status_code == 200, response.json()

    sign_in(client, target)
    response = client.patch(answer_url(created["id"]), json={"status": "accepted"})
    assert response.status_code == 200, response.json()
    assert response.json()["role_id"] is None
    member_role = role_id(db, org["id"], OrgMemberRoleEnum.member)
    assert membership(db, org["id"], target).role_id == member_role


def test_role_falls_back_when_inviter_was_removed(client: TestClient, db, org, make_user) -> None:
    # Учасник з усіма правами може запросити з роллю адміністратора
    manager = add_manager(client, db, org, make_user, [p.value for p in OrgPermissionEnum])
    target = make_user()
    admin_role = role_id(db, org["id"], OrgMemberRoleEnum.admin)
    sign_in(client, manager)
    response = client.post(
        invitations_url(org["id"]),
        json={"login": user_row(db, target).nickname, "role_id": admin_role},
    )
    assert response.status_code == 201, response.json()
    created = response.json()

    sign_in(client, org["owner"])
    assert client.delete(f"/api/organizations/{org['id']}/members/{manager}").status_code == 204

    sign_in(client, target)
    response = client.patch(answer_url(created["id"]), json={"status": "accepted"})
    assert response.status_code == 200, response.json()
    assert response.json()["role_id"] is None
    member_role = role_id(db, org["id"], OrgMemberRoleEnum.member)
    assert membership(db, org["id"], target).role_id == member_role


def test_invitation_of_other_organization_is_not_found(
    client: TestClient, db, org, city_id, make_user
) -> None:
    other = make_org(db, city_id, make_user)
    created = invite(client, other, user_row(db, make_user()).nickname)
    sign_in(client, org["owner"])
    response = client.delete(f"{invitations_url(org['id'])}/{created['id']}")
    assert response.status_code == 404
    assert error_type(response) == "invitation_not_found"


def test_pending_invitation_blocks_join_request(client: TestClient, db, org, make_user) -> None:
    target = make_user()
    invite(client, org, user_row(db, target).nickname)
    sign_in(client, target)
    response = client.post(f"/api/organizations/{org['id']}/join-requests", json={})
    assert response.status_code == 409
    assert error_type(response) == "invitation_pending"


def test_accepted_join_request_closes_invitation(client: TestClient, db, org, make_user) -> None:
    target = make_user()

    # Заявка й запрошення з'явилися паралельно: обидва на розгляді
    async def apply(session) -> int:
        request = JoinRequest(user_id=target, organization_id=org["id"])
        session.add(request)
        await session.flush()
        return request.id

    request_id = db(apply)

    async def add_invitation(session) -> int:
        invitation = OrganizationInvitation(
            organization_id=org["id"], user_id=target, invited_by=org["owner"]
        )
        session.add(invitation)
        await session.flush()
        session.add(
            Notification(
                user_id=target,
                type=NotificationTypeEnum.organization_invitation_received,
                title="t",
                message="m",
                payload={"organization_id": org["id"], "invitation_id": invitation.id},
            )
        )
        return invitation.id

    invitation_id = db(add_invitation)

    sign_in(client, org["owner"])
    response = client.patch(f"/api/join-requests/{request_id}", json={"status": "accepted"})
    assert response.status_code == 200, response.json()
    assert client.get(invitations_url(org["id"])).json()["total"] == 0
    assert notifications(db, target, NotificationTypeEnum.organization_invitation_received) == []

    sign_in(client, target)
    response = client.patch(answer_url(invitation_id), json={"status": "accepted"})
    assert response.status_code == 409
    assert error_type(response) == "invitation_already_answered"


def test_accepted_invitation_cancels_parallel_join_request(
    client: TestClient, db, org, make_user
) -> None:
    target = make_user()
    created = invite(client, org, user_row(db, target).nickname)

    # Заявка з'явилася паралельно із запрошенням, і власник отримав про неї сповіщення
    async def apply(session) -> int:
        request = JoinRequest(user_id=target, organization_id=org["id"])
        session.add(request)
        await session.flush()
        session.add(
            Notification(
                user_id=org["owner"],
                type=NotificationTypeEnum.join_request_received,
                title="t",
                message="m",
                payload={"organization_id": org["id"], "join_request_id": request.id},
                audience_organization_id=org["id"],
            )
        )
        return request.id

    request_id = db(apply)

    sign_in(client, target)
    response = client.patch(answer_url(created["id"]), json={"status": "accepted"})
    assert response.status_code == 200, response.json()

    async def request_status(session) -> JoinRequestStatusEnum:
        return await session.scalar(select(JoinRequest.status).where(JoinRequest.id == request_id))

    assert db(request_status) == JoinRequestStatusEnum.cancelled
    assert notifications(db, org["owner"], NotificationTypeEnum.join_request_received) == []
    sign_in(client, org["owner"])
    response = client.patch(f"/api/join-requests/{request_id}", json={"status": "accepted"})
    assert response.status_code == 409


def test_blocked_organization_invitation_cannot_be_accepted(
    client: TestClient, db, org, make_user
) -> None:
    target = make_user()
    created = invite(client, org, user_row(db, target).nickname)

    async def block(session) -> None:
        organization = await session.get(Organization, org["id"])
        organization.status = OrgStatusEnum.blocked

    db(block)
    sign_in(client, target)
    assert client.get("/api/users/me/invitations").json()["total"] == 0
    response = client.patch(answer_url(created["id"]), json={"status": "accepted"})
    assert response.status_code == 403
    assert error_type(response) == "organization_blocked"
    response = client.patch(answer_url(created["id"]), json={"status": "declined"})
    assert response.status_code == 200
