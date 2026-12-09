"""Підбір свайпами: стрічка проєктів волонтера, колода заявок і стрічка волонтерів організації,
запрошення на проєкти (app/services/matching.py, app/services/invitations.py)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import auth
from app.models import (
    Attendance,
    City,
    Feedback,
    FeedbackTargetEnum,
    InvitationStatusEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationIgnoredUser,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    ProjectInvitation,
    ProjectSkip,
    ProjectStatusEnum,
    RoleEnum,
    User,
    VolunteerSkip,
)
from app.models.experience import ExperienceLevelEnum
from app.schemas.users import today_kyiv
from tests.conftest import add_org_member, error_type, org_member

ADULT = date(1990, 3, 9)


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def minor_birth_date() -> date:
    """Сьогодні 16 років."""
    today = today_kyiv()
    return today.replace(year=today.year - 16, day=min(today.day, 28))


@pytest.fixture
def city_id(db) -> int:
    async def create(session) -> int:
        city = City(name="Тернопіль", region="Тернопільська")
        session.add(city)
        await session.flush()
        return city.id

    return db(create)


@pytest.fixture
def other_city_id(db) -> int:
    async def create(session) -> int:
        city = City(name="Ужгород", region="Закарпатська")
        session.add(city)
        await session.flush()
        return city.id

    return db(create)


@pytest.fixture
def make_user(db, city_id: int):
    counter = iter(range(1, 1000))

    def make(
        *,
        open_to_offers: bool = False,
        birth_date: date = ADULT,
        city: int | None = None,
        role: RoleEnum = RoleEnum.user,
    ) -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"google-match-{n}",
                email=f"match{n}@example.com",
                first_name="Леся",
                last_name="Українка",
                nickname=f"match_{n}",
                phone="+380671234567",
                birth_date=birth_date,
                city_id=city or city_id,
                open_to_offers=open_to_offers,
                parental_consent=birth_date > ADULT,
                platform_role=role,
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

    def make(status: OrgStatusEnum = OrgStatusEnum.approved) -> tuple[int, int]:
        n = next(counter)
        owner_id = make_user()

        async def create(session) -> int:
            org = Organization(
                name=f"Фонд підбору {n}",
                email=f"match-fund{n}@example.com",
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


@pytest.fixture
def make_project(db):
    def make(organization_id: int, **changes) -> int:
        starts_at = changes.pop("starts_at", datetime.now(UTC) + timedelta(days=7))
        fields = {
            "title": "Толока",
            "description": "Опис",
            "is_online": True,
            "capacity": 10,
            "volunteer_hours": Decimal("2"),
            "status": ProjectStatusEnum.published,
        } | changes
        if fields["status"] != ProjectStatusEnum.draft:
            fields.setdefault("published_at", datetime.now(UTC))

        async def create(session) -> int:
            project = Project(
                organization_id=organization_id,
                starts_at=starts_at,
                ends_at=starts_at + timedelta(hours=3),
                **fields,
            )
            session.add(project)
            await session.flush()
            return project.id

        return db(create)

    return make


def add_member(db, organization_id: int, user_id: int, role: OrgMemberRoleEnum) -> None:
    async def create(session) -> None:
        await add_org_member(session, organization_id, user_id, role)
        await session.flush()

    db(create)


def add_hours(db, user_id: int, project_id: int, hours: str) -> int:
    async def create(session) -> int:
        attendance = Attendance(project_id=project_id, user_id=user_id, hours=Decimal(hours))
        session.add(attendance)
        await session.flush()
        return attendance.id

    return db(create)


def add_request(db, organization_id: int, project_id: int | None, user_id: int, **changes) -> int:
    async def create(session) -> int:
        request = JoinRequest(
            user_id=user_id,
            organization_id=organization_id,
            project_id=project_id,
            target=(
                JoinRequestTargetEnum.organization
                if project_id is None
                else JoinRequestTargetEnum.project
            ),
            **changes,
        )
        session.add(request)
        await session.flush()
        return request.id

    return db(create)


def add_row(db, row) -> None:
    async def create(session) -> None:
        session.add(row)
        await session.flush()

    db(create)


def add_invitation(db, project_id: int, organization_id: int, user_id: int, **changes) -> int:
    async def create(session) -> int:
        invitation = ProjectInvitation(
            project_id=project_id, organization_id=organization_id, user_id=user_id, **changes
        )
        session.add(invitation)
        await session.flush()
        return invitation.id

    return db(create)


def get_row(db, model, key):
    async def fetch(session):
        return await session.get(model, key, populate_existing=True)

    return db(fetch)


def notifications(db, user_id: int) -> list[Notification]:
    async def fetch(session) -> list[Notification]:
        result = await session.scalars(
            select(Notification).where(Notification.user_id == user_id).order_by(Notification.id)
        )
        return list(result)

    return db(fetch)


def count(db, model, *filters) -> int:
    async def fetch(session) -> int:
        return await session.scalar(select(func.count()).select_from(model).where(*filters))

    return db(fetch)


def feed_ids(client: TestClient, **params) -> list[int]:
    response = client.get("/api/matching/feed", params=params)
    assert response.status_code == 200, response.text
    return [item["id"] for item in response.json()["items"]]


def deck_ids(client: TestClient, project_id: int) -> list[int]:
    response = client.get(f"/api/matching/projects/{project_id}/volunteers")
    assert response.status_code == 200, response.text
    return [item["id"] for item in response.json()["items"]]


def invite(client: TestClient, project_id: int, user_id: int, **body):
    return client.post(
        f"/api/matching/projects/{project_id}/invitations", json={"user_id": user_id, **body}
    )


# Стрічка проєктів волонтера


def test_feed_requires_auth(client: TestClient) -> None:
    assert client.get("/api/matching/feed").status_code == 401
    assert client.post("/api/matching/feed/1/skip").status_code == 401
    assert client.get("/api/matching/invitations").status_code == 401


def test_feed_shows_open_project_with_organization_and_places(
    client: TestClient, db, make_user, make_org, make_project
) -> None:
    org_id, _ = make_org()
    project_id = make_project(org_id, capacity=3, cover_key="projects/cover.webp")
    add_request(db, org_id, project_id, make_user(), status=JoinRequestStatusEnum.accepted)
    volunteer = make_user()
    sign_in(client, volunteer)

    response = client.get("/api/matching/feed")

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    [item] = body["items"]
    assert item["id"] == project_id
    assert item["organization"] == {"id": org_id, "name": "Фонд підбору 1"}
    assert item["accepted_count"] == 1
    assert item["capacity"] == 3
    assert item["cover_url"].endswith("projects/cover.webp")
    # Точний час — лише учасникам (R-22): у стрічці його немає, є лише день
    assert item["starts_at"] is None
    assert item["starts_on"] is not None
    assert item["details_hidden"] is True
    assert item["hidden_reason"] is None


def test_feed_hides_projects_the_volunteer_cannot_or_need_not_apply_to(
    client: TestClient, db, make_user, make_org, make_project
) -> None:
    org_id, _ = make_org()
    volunteer = make_user(birth_date=minor_birth_date())
    visible = make_project(org_id)
    make_project(org_id, status=ProjectStatusEnum.draft)
    make_project(org_id, status=ProjectStatusEnum.cancelled)
    make_project(org_id, status=ProjectStatusEnum.hidden)
    make_project(org_id, starts_at=datetime.now(UTC) - timedelta(hours=1))
    make_project(org_id, experience_level=ExperienceLevelEnum.interested)
    make_project(org_id, is_adult_only=True)
    full = make_project(org_id, capacity=1)
    add_request(db, org_id, full, make_user(), status=JoinRequestStatusEnum.accepted)
    for status in (JoinRequestStatusEnum.pending, JoinRequestStatusEnum.rejected):
        applied = make_project(org_id)
        add_request(db, org_id, applied, volunteer, status=status)
    skipped = make_project(org_id)
    add_row(db, ProjectSkip(user_id=volunteer, project_id=skipped))
    invited = make_project(org_id)
    add_invitation(db, invited, org_id, volunteer)

    pending_org, _ = make_org(OrgStatusEnum.pending)
    make_project(pending_org)
    blocked_org, _ = make_org(OrgStatusEnum.blocked)
    make_project(blocked_org)
    ignoring_org, ignoring_owner = make_org()
    make_project(ignoring_org)
    add_row(
        db,
        OrganizationIgnoredUser(
            organization_id=ignoring_org, user_id=volunteer, ignored_by=ignoring_owner
        ),
    )
    own_org, _ = make_org()
    make_project(own_org)
    add_member(db, own_org, volunteer, OrgMemberRoleEnum.member)

    sign_in(client, volunteer)
    response = client.get("/api/matching/feed")

    assert [item["id"] for item in response.json()["items"]] == [visible]
    assert response.json()["total"] == 1


def test_feed_checks_adult_only_on_event_day(
    client: TestClient, make_user, make_org, make_project
) -> None:
    """Вимога 18+ — на день початку події за київським часом, як у поданні заявки."""
    today = today_kyiv()
    # 18 років виповнюється через 10 днів
    birthday = today + timedelta(days=10)
    volunteer = make_user(birth_date=birthday.replace(year=birthday.year - 18))
    org_id, _ = make_org()
    make_project(org_id, is_adult_only=True, starts_at=datetime.now(UTC) + timedelta(days=5))
    later = make_project(
        org_id, is_adult_only=True, starts_at=datetime.now(UTC) + timedelta(days=15)
    )
    sign_in(client, volunteer)

    assert feed_ids(client) == [later]


def test_feed_respects_experience_level(
    client: TestClient, db, make_user, make_org, make_project
) -> None:
    org_id, _ = make_org()
    volunteer = make_user()
    past = make_project(org_id, status=ProjectStatusEnum.completed)
    add_hours(db, volunteer, past, "60")
    interested = make_project(org_id, experience_level=ExperienceLevelEnum.interested)
    make_project(org_id, experience_level=ExperienceLevelEnum.amateur)
    sign_in(client, volunteer)

    assert feed_ids(client) == [interested]


def test_feed_puts_own_city_first_then_online_then_soonest(
    client: TestClient, make_user, make_org, make_project, city_id: int, other_city_id: int
) -> None:
    org_id, _ = make_org()
    soon = datetime.now(UTC) + timedelta(days=2)
    later = datetime.now(UTC) + timedelta(days=9)
    elsewhere = make_project(
        org_id, is_online=False, city_id=other_city_id, address="вул. Корзо, 1", starts_at=soon
    )
    online_later = make_project(org_id, starts_at=later)
    online_soon = make_project(org_id, starts_at=soon)
    here = make_project(
        org_id, is_online=False, city_id=city_id, address="вул. Руська, 1", starts_at=later
    )
    sign_in(client, make_user())

    assert feed_ids(client) == [here, online_soon, online_later, elsewhere]
    assert feed_ids(client, limit=2) == [here, online_soon]


def test_skip_removes_project_from_feed_until_reset(
    client: TestClient, db, make_user, make_org, make_project
) -> None:
    org_id, _ = make_org()
    first, second = make_project(org_id), make_project(org_id)
    volunteer = make_user()
    sign_in(client, volunteer)

    assert client.post(f"/api/matching/feed/{first}/skip").status_code == 204
    # Повторний пропуск нічого не змінює
    assert client.post(f"/api/matching/feed/{first}/skip").status_code == 204
    assert feed_ids(client) == [second]
    assert count(db, ProjectSkip, ProjectSkip.user_id == volunteer) == 1

    assert client.delete("/api/matching/feed/skips").status_code == 204
    assert sorted(feed_ids(client)) == sorted([first, second])


def test_skip_needs_a_public_project(client: TestClient, make_user, make_org, make_project) -> None:
    org_id, _ = make_org()
    draft = make_project(org_id, status=ProjectStatusEnum.draft)
    pending_org, _ = make_org(OrgStatusEnum.pending)
    unapproved = make_project(pending_org)
    sign_in(client, make_user())

    for project_id in (draft, unapproved, 999999):
        response = client.post(f"/api/matching/feed/{project_id}/skip")
        assert response.status_code == 404
        assert error_type(response) == "project_not_found"


def test_right_swipe_is_a_regular_join_request(
    client: TestClient, make_user, make_org, make_project
) -> None:
    org_id, _ = make_org()
    project_id = make_project(org_id)
    sign_in(client, make_user())

    response = client.post(f"/api/projects/{project_id}/join-requests", json={})

    assert response.status_code == 201
    assert feed_ids(client) == []


# Колода заявок організації


@pytest.fixture
def reviewer_org(make_org) -> dict[str, int]:
    org_id, owner_id = make_org()
    return {"id": org_id, "owner": owner_id}


def applicants_url(organization_id: int) -> str:
    return f"/api/matching/organizations/{organization_id}/applicants"


def test_applicant_deck_lists_pending_requests_with_cards(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id, capacity=5, title="Прибирання")
    past = make_project(org_id, status=ProjectStatusEnum.completed)
    first, second, third = make_user(), make_user(), make_user()
    attendance = add_hours(db, first, past, "12.5")
    add_row(
        db,
        Feedback(
            attendance_id=attendance,
            target=FeedbackTargetEnum.volunteer,
            author_id=reviewer_org["owner"],
            rating=4,
        ),
    )
    add_request(db, org_id, project_id, make_user(), status=JoinRequestStatusEnum.accepted)
    first_request = add_request(db, org_id, project_id, first, message="Хочу допомогти")
    membership_request = add_request(db, org_id, None, second)
    third_request = add_request(db, org_id, project_id, third)
    sign_in(client, reviewer_org["owner"])

    response = client.get(applicants_url(org_id))

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 3
    assert [item["join_request"]["id"] for item in body["items"]] == [
        first_request,
        membership_request,
        third_request,
    ]
    item = body["items"][0]
    assert item["join_request"]["message"] == "Хочу допомогти"
    assert item["volunteer"]["id"] == first
    assert item["volunteer"]["confirmed_hours"] == "12.50"
    assert item["volunteer"]["average_rating"] == 4.0
    assert item["volunteer"]["reviews_count"] == 1
    assert item["volunteer"]["city"]["name"] == "Тернопіль"
    assert "phone" not in item["volunteer"]
    assert item["project"]["id"] == project_id
    assert item["project"]["title"] == "Прибирання"
    assert item["project"]["accepted_count"] == 1
    assert item["project"]["capacity"] == 5
    # Учасники організації бачать точний час проєкту (R-22)
    assert item["project"]["starts_at"] is not None
    # Заявка на вступ — без проєкту
    assert body["items"][1]["project"] is None
    assert body["items"][1]["volunteer"]["reviews_count"] == 0


def test_applicant_deck_skips_requests_that_cannot_be_accepted(
    client: TestClient, db, make_user, make_org, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    open_project = make_project(org_id)
    started = make_project(org_id, starts_at=datetime.now(UTC) - timedelta(hours=1))
    hidden = make_project(org_id, status=ProjectStatusEnum.hidden)
    pending = add_request(db, org_id, open_project, make_user())
    add_request(db, org_id, open_project, make_user(), status=JoinRequestStatusEnum.rejected)
    add_request(db, org_id, open_project, make_user(), status=JoinRequestStatusEnum.cancelled)
    add_request(db, org_id, started, make_user())
    add_request(db, org_id, hidden, make_user())
    other_org, _ = make_org()
    add_request(db, other_org, make_project(other_org), make_user())
    sign_in(client, reviewer_org["owner"])

    body = client.get(applicants_url(org_id)).json()

    assert [item["join_request"]["id"] for item in body["items"]] == [pending]
    assert body["total"] == 1


def test_applicant_deck_filters_by_project_and_continues_after_cursor(
    client: TestClient, db, make_user, make_org, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id, other_project = make_project(org_id), make_project(org_id)
    requests = [add_request(db, org_id, project_id, make_user()) for _ in range(3)]
    add_request(db, org_id, other_project, make_user())
    sign_in(client, reviewer_org["owner"])

    by_project = client.get(applicants_url(org_id), params={"project_id": project_id}).json()
    assert [item["join_request"]["id"] for item in by_project["items"]] == requests
    assert by_project["total"] == 3

    after_first = client.get(
        applicants_url(org_id), params={"project_id": project_id, "after_id": requests[0]}
    ).json()
    assert [item["join_request"]["id"] for item in after_first["items"]] == requests[1:]
    # total — уся колода, без урахування курсору
    assert after_first["total"] == 3

    limited = client.get(applicants_url(org_id), params={"limit": 1}).json()
    assert len(limited["items"]) == 1
    assert limited["total"] == 4

    foreign_org, _ = make_org()
    foreign = client.get(applicants_url(org_id), params={"project_id": make_project(foreign_org)})
    assert foreign.status_code == 404
    assert error_type(foreign) == "project_not_found"


def test_applicant_deck_requires_review_permission(
    client: TestClient, db, make_user, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    member, admin, stranger = make_user(), make_user(), make_user()
    add_member(db, org_id, member, OrgMemberRoleEnum.member)
    add_member(db, org_id, admin, OrgMemberRoleEnum.admin)

    sign_in(client, member)
    response = client.get(applicants_url(org_id))
    assert response.status_code == 403
    assert error_type(response) == "not_join_request_reviewer"

    sign_in(client, stranger)
    assert client.get(applicants_url(org_id)).status_code == 404

    sign_in(client, admin)
    assert client.get(applicants_url(org_id)).status_code == 200


def test_swipe_decisions_use_the_regular_review(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id)
    yes = add_request(db, org_id, project_id, make_user())
    no = add_request(db, org_id, project_id, make_user())
    sign_in(client, reviewer_org["owner"])

    assert client.patch(f"/api/join-requests/{yes}", json={"status": "accepted"}).status_code == 200
    assert client.patch(f"/api/join-requests/{no}", json={"status": "rejected"}).status_code == 200

    assert client.get(applicants_url(org_id)).json() == {"items": [], "total": 0}


# Стрічка волонтерів для проєкту


def volunteers_url(project_id: int) -> str:
    return f"/api/matching/projects/{project_id}/volunteers"


def test_volunteer_deck_shows_only_adults_open_to_offers(
    client: TestClient, db, make_user, make_org, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id)
    other_project = make_project(org_id)
    shown = make_user(open_to_offers=True)
    make_user()
    make_user(open_to_offers=True, birth_date=minor_birth_date())
    member = make_user(open_to_offers=True)
    add_member(db, org_id, member, OrgMemberRoleEnum.member)
    ignored = make_user(open_to_offers=True)
    add_row(
        db,
        OrganizationIgnoredUser(
            organization_id=org_id, user_id=ignored, ignored_by=reviewer_org["owner"]
        ),
    )
    applied = make_user(open_to_offers=True)
    add_request(db, org_id, project_id, applied, status=JoinRequestStatusEnum.rejected)
    invited = make_user(open_to_offers=True)
    add_invitation(db, project_id, org_id, invited)
    skipped_by_org = make_user(open_to_offers=True)
    add_row(db, VolunteerSkip(project_id=project_id, user_id=skipped_by_org))
    skipped_project = make_user(open_to_offers=True)
    add_row(db, ProjectSkip(user_id=skipped_project, project_id=project_id))
    # Заявка й пропуск на іншому проєкті не заважають
    elsewhere = make_user(open_to_offers=True)
    add_request(db, org_id, other_project, elsewhere)
    add_row(db, VolunteerSkip(project_id=other_project, user_id=elsewhere))
    sign_in(client, reviewer_org["owner"])

    response = client.get(volunteers_url(project_id))

    assert response.status_code == 200
    body = response.json()
    assert sorted(item["id"] for item in body["items"]) == sorted([shown, elsewhere])
    assert body["total"] == 2
    card = next(item for item in body["items"] if item["id"] == shown)
    assert set(card) == {
        "id",
        "first_name",
        "last_name",
        "nickname",
        "city",
        "experience_level",
        "confirmed_hours",
        "average_rating",
        "reviews_count",
    }


def test_volunteer_deck_respects_level_and_orders_by_city_and_hours(
    client: TestClient,
    db,
    make_user,
    make_project,
    reviewer_org: dict[str, int],
    city_id: int,
    other_city_id: int,
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(
        org_id,
        is_online=False,
        city_id=city_id,
        address="вул. Руська, 1",
        experience_level=ExperienceLevelEnum.interested,
    )
    past = make_project(org_id, status=ProjectStatusEnum.completed)
    novice = make_user(open_to_offers=True)
    add_hours(db, novice, past, "50")
    local = make_user(open_to_offers=True)
    add_hours(db, local, past, "60")
    far_experienced = make_user(open_to_offers=True, city=other_city_id)
    add_hours(db, far_experienced, past, "400")
    local_experienced = make_user(open_to_offers=True)
    add_hours(db, local_experienced, past, "200")
    sign_in(client, reviewer_org["owner"])

    assert deck_ids(client, project_id) == [local_experienced, local, far_experienced]


def test_volunteer_deck_rules_for_the_project_and_organization(
    client: TestClient, db, make_user, make_org, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    member, stranger = make_user(), make_user()
    add_member(db, org_id, member, OrgMemberRoleEnum.member)
    project_id = make_project(org_id)

    sign_in(client, member)
    assert error_type(client.get(volunteers_url(project_id))) == "not_join_request_reviewer"
    sign_in(client, stranger)
    assert client.get(volunteers_url(project_id)).status_code == 404
    assert client.get(volunteers_url(999999)).status_code == 404

    sign_in(client, reviewer_org["owner"])
    started = make_project(org_id, starts_at=datetime.now(UTC) - timedelta(hours=1))
    assert error_type(client.get(volunteers_url(started))) == "project_not_open"
    draft = make_project(org_id, status=ProjectStatusEnum.draft)
    assert error_type(client.get(volunteers_url(draft))) == "project_not_open"
    hidden = make_project(org_id, status=ProjectStatusEnum.hidden)
    assert error_type(client.get(volunteers_url(hidden))) == "project_hidden"

    blocked_org, blocked_owner = make_org(OrgStatusEnum.blocked)
    sign_in(client, blocked_owner)
    response = client.get(volunteers_url(make_project(blocked_org)))
    assert response.status_code == 403
    assert error_type(response) == "organization_blocked"


def test_organization_skips_volunteer_until_reset(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id)
    volunteer = make_user(open_to_offers=True)
    sign_in(client, reviewer_org["owner"])

    url = f"/api/matching/projects/{project_id}/volunteers/{volunteer}/skip"
    assert client.post(url).status_code == 204
    assert client.post(url).status_code == 204
    assert deck_ids(client, project_id) == []
    [skip] = db(lambda session: _all(session, VolunteerSkip))
    assert skip.skipped_by == reviewer_org["owner"]

    missing = client.post(f"/api/matching/projects/{project_id}/volunteers/999999/skip")
    assert missing.status_code == 404
    assert error_type(missing) == "volunteer_not_open_to_offers"

    reset = client.delete(f"/api/matching/projects/{project_id}/volunteer-skips")
    assert reset.status_code == 204
    assert deck_ids(client, project_id) == [volunteer]


async def _all(session, model) -> list:
    return list(await session.scalars(select(model)))


# Запрошення


def test_invitation_notifies_volunteer(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id, title="Посадка дерев")
    volunteer = make_user(open_to_offers=True)
    sign_in(client, reviewer_org["owner"])

    response = invite(client, project_id, volunteer, message="Чекаємо на вас!")

    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "pending"
    assert body["user_id"] == volunteer
    assert body["organization_id"] == org_id
    assert body["message"] == "Чекаємо на вас!"
    invitation = get_row(db, ProjectInvitation, body["id"])
    assert invitation.invited_by == reviewer_org["owner"]
    [notification] = notifications(db, volunteer)
    assert notification.type == NotificationTypeEnum.project_invitation_received
    assert notification.audience_organization_id is None
    assert notification.payload == {"organization_id": org_id, "project_id": project_id}
    assert "Посадка дерев" in notification.message
    # Запрошений більше не в стрічці організації, а проєкт — не в стрічці волонтера
    assert deck_ids(client, project_id) == []
    sign_in(client, volunteer)
    assert feed_ids(client) == []


def test_invitation_checks_the_volunteer(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id, experience_level=ExperienceLevelEnum.interested)
    easy_project = make_project(org_id)
    sign_in(client, reviewer_org["owner"])

    not_open = make_user()
    minor = make_user(open_to_offers=True, birth_date=minor_birth_date())
    skipped_project = make_user(open_to_offers=True)
    add_row(db, ProjectSkip(user_id=skipped_project, project_id=easy_project))
    for user_id in (not_open, minor, skipped_project, 999999):
        response = invite(client, easy_project, user_id)
        assert response.status_code == 404
        assert error_type(response) == "volunteer_not_open_to_offers"

    member = make_user(open_to_offers=True)
    add_member(db, org_id, member, OrgMemberRoleEnum.member)
    assert error_type(invite(client, easy_project, member)) == "applicant_already_member"

    ignored = make_user(open_to_offers=True)
    add_row(
        db,
        OrganizationIgnoredUser(
            organization_id=org_id, user_id=ignored, ignored_by=reviewer_org["owner"]
        ),
    )
    assert error_type(invite(client, easy_project, ignored)) == "volunteer_ignored"

    applied = make_user(open_to_offers=True)
    add_request(db, org_id, easy_project, applied, status=JoinRequestStatusEnum.cancelled)
    assert error_type(invite(client, easy_project, applied)) == "volunteer_already_applied"

    novice = make_user(open_to_offers=True)
    response = invite(client, project_id, novice)
    assert response.status_code == 403
    assert error_type(response) == "applicant_level_too_low"

    volunteer = make_user(open_to_offers=True)
    assert invite(client, easy_project, volunteer).status_code == 201
    again = invite(client, easy_project, volunteer)
    assert again.status_code == 409
    assert error_type(again) == "invitation_already_sent"

    # Організація може передумати після власного пропуску
    changed_mind = make_user(open_to_offers=True)
    add_row(db, VolunteerSkip(project_id=easy_project, user_id=changed_mind))
    assert invite(client, easy_project, changed_mind).status_code == 201


def test_invitation_checks_the_project(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    volunteer = make_user(open_to_offers=True)
    full = make_project(org_id, capacity=1)
    add_request(db, org_id, full, make_user(), status=JoinRequestStatusEnum.accepted)
    started = make_project(org_id, starts_at=datetime.now(UTC) - timedelta(hours=1))
    sign_in(client, reviewer_org["owner"])

    assert error_type(invite(client, full, volunteer)) == "project_full"
    assert error_type(invite(client, started, volunteer)) == "project_not_open"

    member = make_user()
    add_member(db, org_id, member, OrgMemberRoleEnum.member)
    sign_in(client, member)
    assert error_type(invite(client, make_project(org_id), volunteer)) == (
        "not_join_request_reviewer"
    )


def test_invitation_validates_body(
    client: TestClient, make_project, reviewer_org: dict[str, int]
) -> None:
    project_id = make_project(reviewer_org["id"])
    sign_in(client, reviewer_org["owner"])

    assert client.post(f"/api/matching/projects/{project_id}/invitations", json={}).status_code == (
        422
    )
    too_long = invite(client, project_id, 1, message="а" * 1001)
    assert too_long.status_code == 422
    extra = invite(client, project_id, 1, status="accepted")
    assert extra.status_code == 422


def my_invitations(client: TestClient, **params) -> dict:
    response = client.get("/api/matching/invitations", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_volunteer_lists_invitations(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    volunteer = make_user(open_to_offers=True)
    open_project = make_project(org_id, title="Відкритий")
    started = make_project(org_id, starts_at=datetime.now(UTC) - timedelta(hours=1))
    declined_project = make_project(org_id)
    old = add_invitation(db, started, org_id, volunteer)
    declined = add_invitation(
        db, declined_project, org_id, volunteer, status=InvitationStatusEnum.declined
    )
    fresh = add_invitation(db, open_project, org_id, volunteer, message="Привіт")
    add_invitation(db, open_project, org_id, make_user(open_to_offers=True))
    sign_in(client, volunteer)

    everything = my_invitations(client)
    assert [item["id"] for item in everything["items"]] == [fresh, declined, old]
    assert everything["total"] == 3
    item = everything["items"][0]
    assert item["can_respond"] is True
    assert item["message"] == "Привіт"
    assert item["project"]["title"] == "Відкритий"
    assert item["project"]["organization"]["id"] == org_id
    assert item["project"]["starts_at"] is None
    assert [entry["can_respond"] for entry in everything["items"]] == [True, False, False]

    pending = my_invitations(client, pending=True)
    assert [item["id"] for item in pending["items"]] == [fresh]
    assert pending["total"] == 1


def test_accepting_invitation_is_a_match(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    admin = make_user()
    add_member(db, org_id, admin, OrgMemberRoleEnum.admin)
    project_id = make_project(org_id, title="Толока в парку")
    volunteer = make_user(open_to_offers=True)
    invitation_id = add_invitation(db, project_id, org_id, volunteer, invited_by=admin)
    sign_in(client, volunteer)

    response = client.post(f"/api/matching/invitations/{invitation_id}/accept")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "accepted"
    assert body["responded_at"] is not None
    request = get_row(db, JoinRequest, body["join_request"]["id"])
    assert request.status == JoinRequestStatusEnum.accepted
    assert request.project_id == project_id
    assert request.reviewed_by == admin
    assert request.reviewed_at is not None
    # Учасник бачить точний час, як після звичайного схвалення (R-22)
    project = client.get(f"/api/projects/{project_id}").json()
    assert project["starts_at"] is not None
    assert project["accepted_count"] == 1

    for reviewer in (reviewer_org["owner"], admin):
        [notification] = notifications(db, reviewer)
        assert notification.type == NotificationTypeEnum.project_invitation_accepted
        assert notification.audience_organization_id == org_id
        assert notification.payload == {
            "organization_id": org_id,
            "project_id": project_id,
            "join_request_id": request.id,
        }

    again = client.post(f"/api/matching/invitations/{invitation_id}/accept")
    assert again.status_code == 409
    assert error_type(again) == "invitation_already_answered"


def test_accepting_invitation_approves_pending_request(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id)
    volunteer = make_user()
    invitation_id = add_invitation(
        db, project_id, org_id, volunteer, invited_by=reviewer_org["owner"]
    )
    request_id = add_request(db, org_id, project_id, volunteer)
    sign_in(client, volunteer)

    response = client.post(f"/api/matching/invitations/{invitation_id}/accept")

    assert response.status_code == 200
    assert response.json()["join_request"]["id"] == request_id
    assert get_row(db, JoinRequest, request_id).status == JoinRequestStatusEnum.accepted
    assert count(db, JoinRequest, JoinRequest.user_id == volunteer) == 1


def test_accepting_invitation_checks_project_and_requirements(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    volunteer = make_user()
    sign_in(client, volunteer)

    def accept(project_id: int) -> object:
        invitation_id = add_invitation(db, project_id, org_id, volunteer)
        return client.post(f"/api/matching/invitations/{invitation_id}/accept")

    started = make_project(org_id, starts_at=datetime.now(UTC) - timedelta(hours=1))
    assert error_type(accept(started)) == "project_not_open"
    cancelled = make_project(org_id, status=ProjectStatusEnum.cancelled)
    assert error_type(accept(cancelled)) == "project_not_open"
    full = make_project(org_id, capacity=1)
    add_request(db, org_id, full, make_user(), status=JoinRequestStatusEnum.accepted)
    assert error_type(accept(full)) == "project_full"
    # Вимоги могли посилити вже після запрошення
    demanding = make_project(org_id, experience_level=ExperienceLevelEnum.pro)
    assert error_type(accept(demanding)) == "experience_level_too_low"
    joined = make_project(org_id)
    add_request(db, org_id, joined, volunteer, status=JoinRequestStatusEnum.accepted)
    assert error_type(accept(joined)) == "project_join_request_already_active"

    add_row(
        db,
        OrganizationIgnoredUser(
            organization_id=org_id, user_id=volunteer, ignored_by=reviewer_org["owner"]
        ),
    )
    assert error_type(accept(make_project(org_id))) == "applicant_ignored"
    assert count(db, JoinRequest, JoinRequest.status == JoinRequestStatusEnum.pending) == 0


def test_declining_invitation(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id)
    volunteer = make_user()
    invitation_id = add_invitation(db, project_id, org_id, volunteer)
    sign_in(client, volunteer)

    response = client.post(f"/api/matching/invitations/{invitation_id}/decline")

    assert response.status_code == 200
    assert response.json()["status"] == "declined"
    assert notifications(db, reviewer_org["owner"]) == []
    for action in ("accept", "decline"):
        again = client.post(f"/api/matching/invitations/{invitation_id}/{action}")
        assert again.status_code == 409
        assert error_type(again) == "invitation_already_answered"


def test_invitation_belongs_to_its_volunteer(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    invitation_id = add_invitation(db, make_project(org_id), org_id, make_user())
    sign_in(client, make_user())

    for action in ("accept", "decline"):
        response = client.post(f"/api/matching/invitations/{invitation_id}/{action}")
        assert response.status_code == 404
        assert error_type(response) == "invitation_not_found"
    assert client.post("/api/matching/invitations/999999/accept").status_code == 404


def test_organization_lists_sent_invitations(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id)
    first, second = make_user(), make_user()
    older = add_invitation(db, project_id, org_id, first, status=InvitationStatusEnum.declined)
    newer = add_invitation(db, project_id, org_id, second)
    add_invitation(db, make_project(org_id), org_id, first)
    sign_in(client, reviewer_org["owner"])

    response = client.get(f"/api/matching/projects/{project_id}/invitations")

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 2
    assert [(item["id"], item["status"]) for item in body["items"]] == [
        (newer, "pending"),
        (older, "declined"),
    ]
    assert body["items"][0]["volunteer"]["id"] == second

    member = make_user()
    add_member(db, org_id, member, OrgMemberRoleEnum.member)
    sign_in(client, member)
    assert client.get(f"/api/matching/projects/{project_id}/invitations").status_code == 403


# Картка волонтера, профіль і видалення проєкту


def test_card_of_volunteer_open_to_offers(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    open_volunteer = make_user(open_to_offers=True)
    minor = make_user(open_to_offers=True, birth_date=minor_birth_date())
    closed = make_user()
    reviews_only = make_user()

    async def reviews_role(session) -> None:
        role = OrganizationRole(
            organization_id=org_id, name="Відгуки", permissions=["leave_reviews"]
        )
        session.add(role)
        await session.flush()
        session.add(
            OrganizationMember(organization_id=org_id, user_id=reviews_only, role_id=role.id)
        )

    db(reviews_role)

    sign_in(client, reviewer_org["owner"])
    assert client.get(f"/api/users/{open_volunteer}/card").status_code == 200
    assert client.get(f"/api/users/{minor}/card").status_code == 403
    assert client.get(f"/api/users/{closed}/card").status_code == 403

    # Запрошення дає доступ і після того, як волонтер вимкнув пропозиції
    add_invitation(db, make_project(org_id), org_id, closed)
    assert client.get(f"/api/users/{closed}/card").status_code == 200

    sign_in(client, reviews_only)
    assert client.get(f"/api/users/{open_volunteer}/card").status_code == 403
    sign_in(client, make_user())
    assert client.get(f"/api/users/{open_volunteer}/card").status_code == 403


def test_profile_open_to_offers(client: TestClient, db, make_user) -> None:
    adult = make_user()
    sign_in(client, adult)

    assert client.get("/api/users/me").json()["open_to_offers"] is False
    response = client.patch("/api/users/me", json={"open_to_offers": True})
    assert response.status_code == 200
    assert response.json()["open_to_offers"] is True
    assert get_row(db, User, adult).open_to_offers is True

    null = client.patch("/api/users/me", json={"open_to_offers": None})
    assert null.status_code == 422
    assert error_type(null) == "null_not_allowed"

    minor = make_user(birth_date=minor_birth_date())
    sign_in(client, minor)
    response = client.patch("/api/users/me", json={"open_to_offers": True})
    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert error["type"] == "open_to_offers_adults_only"
    assert error["loc"] == ["body", "open_to_offers"]
    assert error["ctx"] == {"adult_age": 18}


def test_becoming_a_minor_withdraws_consent(client: TestClient, db, make_user) -> None:
    user_id = make_user(open_to_offers=True)

    async def parental_consent(session) -> None:
        user = await session.get(User, user_id)
        user.parental_consent = True

    db(parental_consent)
    sign_in(client, user_id)

    response = client.patch("/api/users/me", json={"birth_date": minor_birth_date().isoformat()})

    assert response.status_code == 200
    assert response.json()["open_to_offers"] is False


def test_admin_deletes_project_with_matching_records(
    client: TestClient, db, make_user, make_project, reviewer_org: dict[str, int]
) -> None:
    org_id = reviewer_org["id"]
    project_id = make_project(org_id)
    volunteer = make_user(open_to_offers=True)
    add_invitation(db, project_id, org_id, volunteer)
    add_row(db, ProjectSkip(user_id=make_user(), project_id=project_id))
    add_row(db, VolunteerSkip(project_id=project_id, user_id=volunteer))
    sign_in(client, make_user(role=RoleEnum.admin))

    response = client.request(
        "delete", f"/api/admin/projects/{project_id}", json={"reason": "Спам"}
    )

    assert response.status_code == 204
    assert count(db, ProjectInvitation) == 0
    assert count(db, ProjectSkip) == 0
    assert count(db, VolunteerSkip) == 0
