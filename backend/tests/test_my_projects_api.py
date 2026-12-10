"""Майбутні й пройдені проєкти волонтера (R-22, R-26)."""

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
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from tests.conftest import org_member

NOW = datetime.now(UTC).replace(microsecond=0)
DAY = timedelta(days=1)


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
                google_sub=f"mp-google-{n}",
                email=f"mp_user_{n}@example.com",
                first_name="Тарас",
                last_name="Шевченко",
                nickname=f"mp_user_{n}",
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
def org_id(db, city_id: int, make_user) -> int:
    owner_id = make_user()

    async def create(session) -> int:
        org = Organization(
            name="Благодійний фонд",
            email="mp_fund@example.com",
            phone="+380679998877",
            city_id=city_id,
            status=OrgStatusEnum.approved,
            created_by=owner_id,
        )
        org.members.append(org_member(org, owner_id, OrgMemberRoleEnum.owner))
        session.add(org)
        await session.flush()
        return org.id

    return db(create)


@pytest.fixture
def make_project(db, org_id: int):
    def make(
        starts_in: timedelta,
        *,
        status: ProjectStatusEnum = ProjectStatusEnum.published,
        duration: timedelta = timedelta(hours=3),
    ) -> int:
        async def create(session) -> int:
            project = Project(
                organization_id=org_id,
                title="Прибирання парку",
                description="Опис",
                starts_at=NOW + starts_in,
                ends_at=NOW + starts_in + duration,
                is_online=True,
                capacity=10,
                volunteer_hours=Decimal("2"),
                categories=["ecology"],
                status=status,
                published_at=NOW - 60 * DAY,
            )
            session.add(project)
            await session.flush()
            return project.id

        return db(create)

    return make


@pytest.fixture
def add_request(db, org_id: int):
    def add(
        project_id: int,
        user_id: int,
        status: JoinRequestStatusEnum = JoinRequestStatusEnum.accepted,
    ) -> None:
        async def create(session) -> None:
            session.add(
                JoinRequest(
                    user_id=user_id,
                    organization_id=org_id,
                    project_id=project_id,
                    target=JoinRequestTargetEnum.project,
                    status=status,
                )
            )

        db(create)

    return add


def add_attendance(db, project_id: int, user_id: int, hours: str) -> int:
    async def create(session) -> int:
        attendance = Attendance(project_id=project_id, user_id=user_id, hours=Decimal(hours))
        session.add(attendance)
        await session.flush()
        return attendance.id

    return db(create)


def add_feedback(db, attendance_id: int, author_id: int, target: FeedbackTargetEnum) -> None:
    async def create(session) -> None:
        session.add(
            Feedback(attendance_id=attendance_id, author_id=author_id, target=target, rating=5)
        )

    db(create)


def my_projects(client: TestClient, status: str, **params):
    response = client.get("/api/users/me/projects", params={"status": status, **params})
    assert response.status_code == 200, response.text
    return response.json()


def ids(items: list[dict]) -> list[int]:
    return [item["project"]["id"] for item in items]


def test_upcoming_are_accepted_unfinished_projects_nearest_first(
    client: TestClient, make_user, make_project, add_request
) -> None:
    user_id = make_user()
    later = make_project(10 * DAY)
    sooner = make_project(2 * DAY)
    running = make_project(-timedelta(hours=1))
    for project_id in (later, sooner, running):
        add_request(project_id, user_id)
    add_request(make_project(-5 * DAY), user_id)
    add_request(make_project(3 * DAY, status=ProjectStatusEnum.completed), user_id)
    add_request(make_project(3 * DAY, status=ProjectStatusEnum.cancelled), user_id)
    for status in (
        JoinRequestStatusEnum.pending,
        JoinRequestStatusEnum.rejected,
        JoinRequestStatusEnum.cancelled,
    ):
        add_request(make_project(4 * DAY), user_id, status)
    sign_in(client, user_id)

    items = my_projects(client, "upcoming")

    assert ids(items) == [running, sooner, later]
    assert all(item["hours"] is None for item in items)
    assert all(item["attendance_id"] is None for item in items)
    assert not any(item["has_project_feedback"] for item in items)


def test_completed_projects_with_hours_latest_first(
    client: TestClient, db, org_id, make_user, make_project, add_request
) -> None:
    user_id = make_user()
    confirmed = make_project(-10 * DAY)
    unconfirmed = make_project(-3 * DAY)
    # Організатор завершив проєкт, що вже почався, раніше за ends_at
    closed_early = make_project(-timedelta(hours=1), status=ProjectStatusEnum.completed)
    hidden = make_project(-20 * DAY, status=ProjectStatusEnum.hidden)
    no_show = make_project(-4 * DAY)
    cancelled = make_project(-5 * DAY, status=ProjectStatusEnum.cancelled)
    running = make_project(-timedelta(hours=1))
    for project_id in (confirmed, unconfirmed, closed_early, hidden, no_show, cancelled, running):
        add_request(project_id, user_id)
    add_attendance(db, confirmed, user_id, "2.5")
    add_attendance(db, no_show, user_id, "0")
    add_request(make_project(-6 * DAY), user_id, JoinRequestStatusEnum.pending)
    sign_in(client, user_id)

    items = my_projects(client, "completed")

    # Неявка (0 годин) теж у списку: про неї волонтерові приходить сповіщення
    assert ids(items) == [closed_early, unconfirmed, no_show, confirmed, hidden]
    assert [item["hours"] for item in items] == [None, None, "0.00", "2.50", None]
    # Підтверджена участь — у no_show і confirmed; відгук за неявкою залишити не можна
    attendance_ids = [item["attendance_id"] for item in items]
    assert attendance_ids[2] is not None and attendance_ids[3] is not None
    assert attendance_ids[:2] == [None, None] and attendance_ids[4] is None
    # Статус з урахуванням часу: опублікований проєкт, подія якого минула, уже завершений
    statuses = [item["project"]["status"] for item in items]
    assert statuses == ["completed", "completed", "completed", "completed", "hidden"]
    project = items[3]["project"]
    assert project["title"] == "Прибирання парку"
    assert project["organization"] == {"id": org_id, "name": "Благодійний фонд"}
    # Волонтер — підтверджений учасник, тож точний час йому видно (R-22)
    assert project["details_hidden"] is False
    assert project["starts_at"] is not None and project["ends_at"] is not None
    # Подія, що ще триває, пройденою не стала
    upcoming = my_projects(client, "upcoming")
    assert ids(upcoming) == [running]
    assert upcoming[0]["project"]["status"] == "published"


def test_completed_ordered_by_start_not_planned_end(
    client: TestClient, make_user, make_project, add_request
) -> None:
    """Дострокове завершення не піднімає проєкт вище за ті, що почалися пізніше."""
    user_id = make_user()
    # Чотириденна подія, яку організатор завершив на другий день: ends_at ще через 2 дні
    long_closed_early = make_project(-2 * DAY, status=ProjectStatusEnum.completed, duration=4 * DAY)
    short = make_project(-DAY)
    for project_id in (long_closed_early, short):
        add_request(project_id, user_id)
    sign_in(client, user_id)

    assert ids(my_projects(client, "completed")) == [short, long_closed_early]


def test_other_volunteers_records_are_not_shown(
    client: TestClient, db, make_user, make_project, add_request
) -> None:
    user_id, other_id = make_user(), make_user()
    past, future = make_project(-3 * DAY), make_project(3 * DAY)
    shared = make_project(-5 * DAY)
    for project_id in (past, future, shared):
        add_request(project_id, other_id)
    add_attendance(db, past, other_id, "2")
    add_attendance(db, shared, other_id, "7")
    add_request(shared, user_id)
    sign_in(client, user_id)

    assert my_projects(client, "upcoming") == []
    items = my_projects(client, "completed")
    assert ids(items) == [shared]
    assert items[0]["hours"] is None


def test_pagination(client: TestClient, make_user, make_project, add_request) -> None:
    user_id = make_user()
    projects = [make_project(-n * DAY) for n in (2, 3, 4)]
    for project_id in projects:
        add_request(project_id, user_id)
    sign_in(client, user_id)

    assert ids(my_projects(client, "completed", limit=2)) == projects[:2]
    assert ids(my_projects(client, "completed", limit=2, offset=2)) == projects[2:]


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"status": "published"},
        {"status": "completed", "limit": 0},
        {"status": "completed", "limit": 101},
        {"status": "completed", "offset": -1},
    ],
)
def test_invalid_params(client: TestClient, make_user, params) -> None:
    sign_in(client, make_user())

    assert client.get("/api/users/me/projects", params=params).status_code == 422


def test_requires_auth(client: TestClient) -> None:
    assert client.get("/api/users/me/projects?status=completed").status_code == 401


def test_completed_shows_whether_project_feedback_was_left(
    client: TestClient, db, make_user, make_project, add_request
) -> None:
    """Профіль показує кнопку відгуку прямо в списку пройдених проєктів (R-28)."""
    user_id, other_id = make_user(), make_user()
    reviewed, not_reviewed = make_project(-3 * DAY), make_project(-5 * DAY)
    for project_id in (reviewed, not_reviewed):
        add_request(project_id, user_id)
        add_request(project_id, other_id)
    reviewed_attendance = add_attendance(db, reviewed, user_id, "2")
    not_reviewed_attendance = add_attendance(db, not_reviewed, user_id, "3")
    add_feedback(db, reviewed_attendance, user_id, FeedbackTargetEnum.project)
    # Відгук організації про волонтера — не відгук волонтера про проєкт
    add_feedback(db, not_reviewed_attendance, None, FeedbackTargetEnum.volunteer)
    # Чужий відгук про той самий проєкт не впливає
    other_attendance = add_attendance(db, not_reviewed, other_id, "3")
    add_feedback(db, other_attendance, other_id, FeedbackTargetEnum.project)
    sign_in(client, user_id)

    items = my_projects(client, "completed")

    assert ids(items) == [reviewed, not_reviewed]
    assert [item["attendance_id"] for item in items] == [
        reviewed_attendance,
        not_reviewed_attendance,
    ]
    assert [item["has_project_feedback"] for item in items] == [True, False]
