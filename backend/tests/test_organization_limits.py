"""Ліміти організацій на користувача: членств (MAX_ORGANIZATIONS_PER_USER) і власних
організацій на перевірці (MAX_PENDING_ORGANIZATIONS)."""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import auth
from app.models import (
    City,
    InvitationStatusEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    Organization,
    OrganizationDraft,
    OrganizationInvitation,
    OrganizationMember,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    User,
)
from app.services import organizations as organizations_service
from tests.conftest import error_type, org_member


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def error_ctx(response) -> dict:
    [error] = response.json()["detail"]
    return error.get("ctx", {})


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

    def make() -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"google-limits-{n}",
                email=f"limits{n}@example.com",
                first_name="Леся",
                last_name="Українка",
                nickname=f"limits_{n}",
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
def make_org(db, city_id: int, make_user):
    """Організація з власником і, за потреби, рядовими учасниками; id організації."""
    counter = iter(range(1, 1000))

    def make(
        owner_id: int | None = None,
        *,
        status: OrgStatusEnum = OrgStatusEnum.approved,
        members: tuple[int, ...] = (),
        created_by: int | None = None,
    ) -> int:
        owner_id = owner_id or make_user()
        n = next(counter)

        async def create(session) -> int:
            organization = Organization(
                name=f"Фонд {n}",
                email=f"fund{n}@example.com",
                phone="+380671112233",
                city_id=city_id,
                status=status,
                created_by=created_by or owner_id,
            )
            organization.members.append(org_member(organization, owner_id, OrgMemberRoleEnum.owner))
            for member_id in members:
                organization.members.append(org_member(organization, member_id))
            session.add(organization)
            await session.flush()
            return organization.id

        return db(create)

    return make


@pytest.fixture
def form(city_id: int) -> dict:
    # Без ЄДРПОУ: код унікальний, а організацій тут створюється кілька
    return {
        "name": "Добрі справи",
        "email": "info@dobri.org.ua",
        "phone": "+380671234567",
        "city_id": city_id,
    }


@pytest.fixture
def small_limit(monkeypatch: pytest.MonkeyPatch) -> int:
    """Ліміт членств 2 замість 50: щоб не створювати десятки організацій."""
    monkeypatch.setattr(organizations_service, "MAX_ORGANIZATIONS_PER_USER", 2)
    return 2


def set_status(db, organization_id: int, status: OrgStatusEnum) -> None:
    async def change(session) -> None:
        organization = await session.get(Organization, organization_id)
        organization.status = status

    db(change)


def stored_status(db, organization_id: int) -> OrgStatusEnum:
    async def load(session) -> OrgStatusEnum:
        return await session.scalar(
            select(Organization.status).where(Organization.id == organization_id)
        )

    return db(load)


def membership_count(db, user_id: int) -> int:
    async def count(session) -> int:
        rows = await session.scalars(
            select(OrganizationMember.organization_id).where(OrganizationMember.user_id == user_id)
        )
        return len(list(rows))

    return db(count)


# Організації на перевірці


def test_third_pending_organization_is_rejected(client: TestClient, db, make_user, form) -> None:
    sign_in(client, make_user())
    first = client.post("/api/organizations", json=form)
    second = client.post("/api/organizations", json=form)
    assert first.status_code == 201 and second.status_code == 201

    third = client.post("/api/organizations", json=form)
    assert third.status_code == 409
    assert error_type(third) == "too_many_pending_organizations"
    assert error_ctx(third) == {"limit": organizations_service.MAX_PENDING_ORGANIZATIONS}

    # Розглянута заявка звільняє місце в черзі, хоч би яким було рішення
    set_status(db, first.json()["id"], OrgStatusEnum.approved)
    assert client.post("/api/organizations", json=form).status_code == 201


def test_draft_submit_respects_pending_limit(
    client: TestClient, db, make_user, make_org, form
) -> None:
    user_id = make_user()
    make_org(user_id, status=OrgStatusEnum.pending)
    make_org(user_id, status=OrgStatusEnum.pending)
    sign_in(client, user_id)
    draft = client.post("/api/organizations/drafts", json=form)
    assert draft.status_code == 201

    response = client.post(f"/api/organizations/drafts/{draft.json()['id']}/submit")
    assert response.status_code == 409
    assert error_type(response) == "too_many_pending_organizations"
    # Чернетка лишається: її можна подати пізніше
    assert db(lambda session: session.get(OrganizationDraft, draft.json()["id"])) is not None


def test_resubmit_respects_pending_limit(client: TestClient, db, make_user, make_org) -> None:
    user_id = make_user()
    rejected = make_org(user_id, status=OrgStatusEnum.rejected)
    pending = make_org(user_id, status=OrgStatusEnum.pending)
    make_org(user_id, status=OrgStatusEnum.pending)
    sign_in(client, user_id)

    response = client.post(f"/api/organizations/{rejected}/resubmit")
    assert response.status_code == 409
    assert error_type(response) == "too_many_pending_organizations"
    assert stored_status(db, rejected) == OrgStatusEnum.rejected

    set_status(db, pending, OrgStatusEnum.approved)
    assert client.post(f"/api/organizations/{rejected}/resubmit").status_code == 200
    assert stored_status(db, rejected) == OrgStatusEnum.pending


def test_pending_limit_counts_owned_organizations(
    client: TestClient, make_user, make_org, form
) -> None:
    # Власника визначає роль, а не created_by: власність могли передати
    creator, owner = make_user(), make_user()
    make_org(owner, status=OrgStatusEnum.pending, created_by=creator)
    make_org(owner, status=OrgStatusEnum.pending, created_by=creator)

    sign_in(client, creator)
    assert client.post("/api/organizations", json=form).status_code == 201
    sign_in(client, owner)
    response = client.post("/api/organizations", json=form)
    assert response.status_code == 409
    assert error_type(response) == "too_many_pending_organizations"


# Членства


def test_create_organization_respects_membership_limit(
    client: TestClient, make_user, make_org, form, small_limit: int
) -> None:
    user_id = make_user()
    make_org(members=(user_id,))
    make_org(members=(user_id,))
    sign_in(client, user_id)

    response = client.post("/api/organizations", json=form)
    assert response.status_code == 409
    assert error_type(response) == "too_many_organizations"
    assert error_ctx(response) == {"limit": small_limit}


def test_join_request_respects_membership_limit(
    client: TestClient, make_user, make_org, small_limit: int
) -> None:
    user_id = make_user()
    first = make_org(members=(user_id,))
    make_org(members=(user_id,))
    target = make_org()
    sign_in(client, user_id)

    response = client.post(f"/api/organizations/{target}/join-requests", json={})
    assert response.status_code == 409
    assert error_type(response) == "too_many_organizations"
    assert error_ctx(response) == {"limit": small_limit}

    # Вийшов з однієї — може подати заявку до іншої
    assert client.post(f"/api/organizations/{first}/leave").status_code == 204
    assert client.post(f"/api/organizations/{target}/join-requests", json={}).status_code == 201


def test_accept_join_request_respects_membership_limit(
    client: TestClient, db, make_user, make_org, small_limit: int
) -> None:
    volunteer, owner = make_user(), make_user()
    make_org(members=(volunteer,))
    target = make_org(owner)
    sign_in(client, volunteer)
    created = client.post(f"/api/organizations/{target}/join-requests", json={})
    assert created.status_code == 201
    request_id = created.json()["id"]
    # Поки заявку розглядали, волонтер вступив ще кудись і дійшов до ліміту
    make_org(members=(volunteer,))

    sign_in(client, owner)
    accepted = client.patch(f"/api/join-requests/{request_id}", json={"status": "accepted"})
    assert accepted.status_code == 409
    assert error_type(accepted) == "applicant_too_many_organizations"
    assert error_ctx(accepted) == {"limit": small_limit}
    assert membership_count(db, volunteer) == small_limit

    stored = db(lambda session: session.get(JoinRequest, request_id, populate_existing=True))
    assert stored.status == JoinRequestStatusEnum.pending
    # Відхилити можна
    rejected = client.patch(f"/api/join-requests/{request_id}", json={"status": "rejected"})
    assert rejected.status_code == 200


def test_invitation_respects_membership_limit(
    client: TestClient, db, make_user, make_org, small_limit: int
) -> None:
    invitee, owner = make_user(), make_user()
    first = make_org(members=(invitee,))
    make_org(members=(invitee,))
    target = make_org(owner)

    # Запросити можна: запрошений може звільнити місце, а організація не дізнається, скільки
    # в нього організацій
    sign_in(client, owner)
    email = db(lambda session: session.get(User, invitee)).email
    invited = client.post(f"/api/organizations/{target}/invitations", json={"login": email})
    assert invited.status_code == 201, invited.json()
    invitation_id = invited.json()["id"]

    sign_in(client, invitee)
    response = client.patch(f"/api/invitations/{invitation_id}", json={"status": "accepted"})
    assert response.status_code == 409
    assert error_type(response) == "too_many_organizations"
    assert error_ctx(response) == {"limit": small_limit}
    invitation = db(
        lambda session: session.get(OrganizationInvitation, invitation_id, populate_existing=True)
    )
    assert invitation.status == InvitationStatusEnum.pending

    assert client.post(f"/api/organizations/{first}/leave").status_code == 204
    accepted = client.patch(f"/api/invitations/{invitation_id}", json={"status": "accepted"})
    assert accepted.status_code == 200
    assert membership_count(db, invitee) == small_limit
