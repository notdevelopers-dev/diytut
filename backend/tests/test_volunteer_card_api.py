"""Обмежена картка волонтера: поля й хто її бачить (R-26, NF-04)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app import auth
from app.models import (
    Attendance,
    City,
    Feedback,
    FeedbackTargetEnum,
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
CARD_FIELDS = {
    "id",
    "first_name",
    "last_name",
    "nickname",
    "city",
    "experience_level",
    "confirmed_hours",
    "interests",
    "availability",
    "average_rating",
    "reviews_count",
}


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

    def make() -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"card-google-{n}",
                email=f"card_user_{n}@example.com",
                first_name="Тарас",
                last_name="Шевченко",
                patronymic="Григорович",
                nickname=f"card_user_{n}",
                phone="+380671234567",
                birth_date=date(1990, 3, 9),
                city_id=city_id,
                bio="Пишіть у телеграм @taras",
            )
            session.add(user)
            await session.flush()
            return user.id

        return db(create)

    return make


@pytest.fixture
def make_org(db, city_id: int, make_user):
    counter = iter(range(1, 1000))

    def make(status: OrgStatusEnum = OrgStatusEnum.approved) -> tuple[int, int]:
        n = next(counter)
        owner_id = make_user()

        async def create(session) -> tuple[int, int]:
            org = Organization(
                name=f"Фонд {n}",
                email=f"card_org_{n}@example.com",
                phone="+380679998877",
                city_id=city_id,
                status=status,
                created_by=owner_id,
            )
            org.members.append(org_member(org, owner_id, OrgMemberRoleEnum.owner))
            session.add(org)
            await session.flush()
            return org.id, owner_id

        return db(create)

    return make


@pytest.fixture
def make_project(db):
    def make(organization_id: int) -> int:
        async def create(session) -> int:
            project = Project(
                organization_id=organization_id,
                title="Прибирання парку",
                description="Опис",
                starts_at=STARTED_AT,
                ends_at=STARTED_AT + timedelta(hours=3),
                is_online=True,
                capacity=10,
                volunteer_hours=Decimal("2"),
                categories=["ecology"],
                status=ProjectStatusEnum.published,
                published_at=STARTED_AT - timedelta(days=5),
            )
            session.add(project)
            await session.flush()
            return project.id

        return db(create)

    return make


def add_request(
    db,
    org_id: int,
    user_id: int,
    *,
    project_id: int | None = None,
    status: JoinRequestStatusEnum = JoinRequestStatusEnum.pending,
) -> None:
    async def create(session) -> None:
        session.add(
            JoinRequest(
                user_id=user_id,
                organization_id=org_id,
                project_id=project_id,
                target=JoinRequestTargetEnum.project
                if project_id
                else JoinRequestTargetEnum.organization,
                status=status,
            )
        )

    db(create)


def add_custom_member(db, org_id: int, user_id: int, *permissions: OrgPermissionEnum) -> None:
    async def create(session) -> None:
        role = OrganizationRole(
            organization_id=org_id,
            name=f"Роль {user_id}",
            permissions=[p.value for p in permissions],
        )
        session.add(role)
        await session.flush()
        session.add(OrganizationMember(organization_id=org_id, user_id=user_id, role_id=role.id))

    db(create)


def add_reviewed_attendance(db, project_id: int, user_id: int, hours: str, rating: int) -> None:
    async def create(session) -> None:
        attendance = Attendance(project_id=project_id, user_id=user_id, hours=Decimal(hours))
        session.add(attendance)
        await session.flush()
        session.add(
            Feedback(
                attendance_id=attendance.id, target=FeedbackTargetEnum.volunteer, rating=rating
            )
        )
        # Відгук волонтера про проєкт у його картку не входить
        session.add(
            Feedback(attendance_id=attendance.id, target=FeedbackTargetEnum.project, rating=1)
        )

    db(create)


def card(client: TestClient, user_id: int):
    return client.get(f"/api/users/{user_id}/card")


def test_card_has_only_public_fields(
    client: TestClient, db, city_id, make_user, make_org, make_project
) -> None:
    org_id, owner_id = make_org()
    volunteer_id = make_user()
    for hours, rating in (("40", 5), ("20.5", 4)):
        project_id = make_project(org_id)
        add_request(
            db,
            org_id,
            volunteer_id,
            project_id=project_id,
            status=JoinRequestStatusEnum.accepted,
        )
        add_reviewed_attendance(db, project_id, volunteer_id, hours, rating)
    sign_in(client, owner_id)

    response = card(client, volunteer_id)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == CARD_FIELDS
    assert body["id"] == volunteer_id
    assert body["last_name"] == "Шевченко"
    assert body["city"] == {"id": city_id, "name": "Львів", "region": "Львівська"}
    assert body["confirmed_hours"] == "60.50"
    assert body["experience_level"] == "interested"
    assert body["average_rating"] == 4.5
    assert body["reviews_count"] == 2
    assert body["interests"] == []
    assert body["availability"] == []
    for secret in ("+380671234567", "@example.com", "1990-03-09", "@taras", "Григорович"):
        assert secret not in response.text


def test_own_card_without_history(client: TestClient, make_user) -> None:
    user_id = make_user()
    sign_in(client, user_id)

    body = card(client, user_id).json()

    assert set(body) == CARD_FIELDS
    assert body["confirmed_hours"] == "0.00"
    assert body["experience_level"] == "novice"
    assert body["average_rating"] is None
    assert body["reviews_count"] == 0


def test_card_shows_interests_and_availability(client: TestClient, make_user) -> None:
    user_id = make_user()
    sign_in(client, user_id)
    response = client.patch(
        "/api/users/me",
        json={"interests": ["animals", "ecology"], "availability": ["weekends"]},
    )
    assert response.status_code == 200

    body = card(client, user_id).json()

    # Значення зі сталих наборів: організація бачить їх так само, як волонтер їх обрав
    assert body["interests"] == ["animals", "ecology"]
    assert body["availability"] == ["weekends"]


@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (JoinRequestStatusEnum.pending, 200),
        (JoinRequestStatusEnum.accepted, 200),
        (JoinRequestStatusEnum.rejected, 200),
        (JoinRequestStatusEnum.cancelled, 403),
    ],
)
@pytest.mark.parametrize("to_project", [True, False])
def test_access_depends_on_request_status(
    client: TestClient, db, make_user, make_org, make_project, status, expected, to_project
) -> None:
    org_id, owner_id = make_org()
    volunteer_id = make_user()
    project_id = make_project(org_id) if to_project else None
    add_request(db, org_id, volunteer_id, project_id=project_id, status=status)
    sign_in(client, owner_id)

    assert card(client, volunteer_id).status_code == expected
    # Відгуки про волонтера відкриті тим самим людям, що й картка
    assert client.get(f"/api/users/{volunteer_id}/feedbacks").status_code == expected


def test_organization_sees_card_of_its_member(client: TestClient, db, make_user, make_org) -> None:
    org_id, owner_id = make_org()
    volunteer_id = make_user()

    async def join(session) -> None:
        await add_org_member(session, org_id, volunteer_id, OrgMemberRoleEnum.member)

    db(join)
    sign_in(client, owner_id)

    assert card(client, volunteer_id).status_code == 200


@pytest.mark.parametrize(
    ("permission", "expected"),
    [
        (OrgPermissionEnum.review_requests, 200),
        (OrgPermissionEnum.leave_reviews, 200),
        (OrgPermissionEnum.edit_organization, 403),
    ],
)
def test_access_depends_on_member_permission(
    client: TestClient, db, make_user, make_org, permission, expected
) -> None:
    org_id, _ = make_org()
    viewer_id, volunteer_id = make_user(), make_user()
    add_custom_member(db, org_id, viewer_id, permission)
    add_request(db, org_id, volunteer_id)
    sign_in(client, viewer_id)

    assert card(client, volunteer_id).status_code == expected


@pytest.mark.parametrize(
    "status", [OrgStatusEnum.pending, OrgStatusEnum.rejected, OrgStatusEnum.blocked]
)
def test_unapproved_organization_has_no_access(
    client: TestClient, db, make_user, make_org, status
) -> None:
    org_id, owner_id = make_org(status)
    volunteer_id = make_user()
    add_request(db, org_id, volunteer_id)
    sign_in(client, owner_id)

    assert card(client, volunteer_id).status_code == 403


def test_unrelated_viewers_cannot_tell_whether_user_exists(
    client: TestClient, db, make_user, make_org
) -> None:
    org_id, _ = make_org()
    _, other_owner_id = make_org()
    volunteer_id = make_user()
    # Заявка до однієї організації не відкриває картку іншій
    add_request(db, org_id, volunteer_id)

    for viewer_id in (other_owner_id, make_user()):
        sign_in(client, viewer_id)
        existing, missing = card(client, volunteer_id), card(client, 999999)
        assert existing.status_code == missing.status_code == 403
        assert existing.json() == missing.json()


def test_card_requires_auth_and_valid_id(client: TestClient, make_user) -> None:
    user_id = make_user()
    assert card(client, user_id).status_code == 401

    sign_in(client, user_id)
    assert card(client, 0).status_code == 422
    assert client.get(f"/api/users/{2**63}/card").status_code == 422
