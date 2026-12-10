"""Баланс годин, рівень досвіду й історія участі в профілі волонтера (R-26, R-27)."""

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
    Organization,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from app.models.experience import ExperienceLevelEnum, next_level_info
from tests.conftest import org_member

# Подія вже закінчилася: проєкт завершений, тож участь підтверджено
STARTED_AT = datetime.now(UTC).replace(microsecond=0) - timedelta(days=2)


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
                google_sub=f"google-{n}",
                email=f"user{n}@example.com",
                first_name="Тарас",
                last_name="Шевченко",
                nickname=f"user_{n}",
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
            email="fund@example.com",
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
    counter = iter(range(1, 1000))

    def make() -> int:
        n = next(counter)

        async def create(session) -> int:
            project = Project(
                organization_id=org_id,
                title=f"Проєкт {n}",
                description="Опис",
                starts_at=STARTED_AT,
                ends_at=STARTED_AT + timedelta(hours=3),
                is_online=True,
                capacity=10,
                volunteer_hours=Decimal("2"),
                status=ProjectStatusEnum.completed,
                published_at=STARTED_AT - timedelta(days=5),
            )
            session.add(project)
            await session.flush()
            return project.id

        return db(create)

    return make


def add_attendance(db, project_id: int, user_id: int | None, hours: str) -> int:
    async def create(session) -> int:
        attendance = Attendance(project_id=project_id, user_id=user_id, hours=Decimal(hours))
        session.add(attendance)
        await session.flush()
        return attendance.id

    return db(create)


@pytest.mark.parametrize(
    ("hours", "expected"),
    [
        ("0", (ExperienceLevelEnum.interested, "50.01")),
        ("49.99", (ExperienceLevelEnum.interested, "0.02")),
        ("50", (ExperienceLevelEnum.interested, "0.01")),
        ("50.01", (ExperienceLevelEnum.amateur, "100.00")),
        ("150", (ExperienceLevelEnum.amateur, "0.01")),
        ("500", (ExperienceLevelEnum.pro, "0.01")),
        ("500.01", None),
    ],
)
def test_next_level_info(hours: str, expected) -> None:
    if expected is None:
        assert next_level_info(Decimal(hours)) is None
    else:
        level, missing = expected
        assert next_level_info(Decimal(hours)) == (level, Decimal(missing))


def test_profile_without_attendances(client: TestClient, make_user) -> None:
    sign_in(client, make_user())

    body = client.get("/api/users/me").json()

    assert body["confirmed_hours"] == "0.00"
    assert body["experience_level"] == "novice"
    assert body["next_level"] == "interested"
    assert body["hours_to_next_level"] == "50.01"


@pytest.mark.parametrize(
    ("hours", "level", "next_level", "missing"),
    [
        ("50", "novice", "interested", "0.01"),
        ("50.5", "interested", "amateur", "99.51"),
        ("150", "interested", "amateur", "0.01"),
        ("300", "amateur", "experienced", "0.01"),
        ("500", "experienced", "pro", "0.01"),
        ("500.01", "pro", None, None),
    ],
)
def test_profile_level_and_progress(
    client: TestClient, db, make_user, make_project, hours, level, next_level, missing
) -> None:
    user_id = make_user()
    add_attendance(db, make_project(), user_id, hours)
    sign_in(client, user_id)

    body = client.get("/api/users/me").json()

    assert Decimal(body["confirmed_hours"]) == Decimal(hours)
    assert body["experience_level"] == level
    assert body["next_level"] == next_level
    assert body["hours_to_next_level"] == missing


def test_balance_sums_own_attendances(client: TestClient, db, make_user, make_project) -> None:
    user_id, other_id = make_user(), make_user()
    for hours in ("30", "25.5", "0"):
        add_attendance(db, make_project(), user_id, hours)
    add_attendance(db, make_project(), other_id, "100")
    # Знеособлений запис видаленого акаунта нікому не належить
    add_attendance(db, make_project(), None, "100")
    sign_in(client, user_id)

    body = client.get("/api/users/me").json()

    assert body["confirmed_hours"] == "55.50"
    assert body["experience_level"] == "interested"
    assert body["next_level"] == "amateur"
    assert body["hours_to_next_level"] == "94.51"


def test_update_profile_returns_balance(client: TestClient, db, make_user, make_project) -> None:
    user_id = make_user()
    add_attendance(db, make_project(), user_id, "60")
    sign_in(client, user_id)

    response = client.patch("/api/users/me", json={"bio": "Новий опис"})

    assert response.status_code == 200
    assert response.json()["confirmed_hours"] == "60.00"
    assert response.json()["experience_level"] == "interested"


def test_auth_me_returns_experience_level(client: TestClient, db, make_user, make_project) -> None:
    user_id = make_user()
    sign_in(client, user_id)
    assert client.get("/api/auth/me").json()["user"]["experience_level"] == "novice"

    add_attendance(db, make_project(), user_id, "51")

    user = client.get("/api/auth/me").json()["user"]
    assert user["experience_level"] == "interested"
    # Сума й прогрес — лише в GET /users/me
    assert "confirmed_hours" not in user


def test_hours_return_balance_and_history_newest_first(
    client: TestClient, db, make_user, make_project, org_id: int
) -> None:
    user_id, other_id = make_user(), make_user()
    projects = [make_project() for _ in range(3)]
    ids = [
        add_attendance(db, project_id, user_id, hours)
        for project_id, hours in zip(projects, ("2", "0", "3.5"), strict=True)
    ]
    add_attendance(db, projects[0], other_id, "9")
    add_attendance(db, make_project(), None, "9")
    sign_in(client, user_id)

    response = client.get("/api/users/me/hours")

    assert response.status_code == 200
    body = response.json()
    assert body["confirmed_hours"] == "5.50"
    assert body["experience_level"] == "novice"
    assert body["next_level"] == "interested"
    assert body["hours_to_next_level"] == "44.51"
    assert body["total"] == 3
    items = body["items"]
    assert [item["id"] for item in items] == ids[::-1]
    assert [Decimal(item["hours"]) for item in items] == [Decimal("3.5"), Decimal(0), Decimal(2)]
    assert set(items[0]) == {
        "id",
        "hours",
        "confirmed_at",
        "updated_at",
        "project",
        "has_project_feedback",
    }
    assert items[0]["project"]["id"] == projects[2]
    assert items[0]["project"]["organization_id"] == org_id
    assert set(items[0]["project"]) == {"id", "organization_id", "title"}


def test_hours_history_is_paginated(client: TestClient, db, make_user, make_project) -> None:
    user_id = make_user()
    ids = [add_attendance(db, make_project(), user_id, "1") for _ in range(3)]
    sign_in(client, user_id)

    body = client.get("/api/users/me/hours", params={"limit": 2, "offset": 1}).json()

    # total — усі записи, а не розмір сторінки; баланс не залежить від сторінки
    assert body["total"] == 3
    assert body["confirmed_hours"] == "3.00"
    assert [item["id"] for item in body["items"]] == ids[::-1][1:]


def add_feedback(db, attendance_id: int, target: FeedbackTargetEnum) -> None:
    async def create(session) -> None:
        session.add(Feedback(attendance_id=attendance_id, target=target, rating=5))

    db(create)


def test_hours_show_whether_project_feedback_was_left(
    client: TestClient, db, make_user, make_project
) -> None:
    user_id = make_user()
    reviewed, not_reviewed, reviewed_by_org = (
        add_attendance(db, make_project(), user_id, "2") for _ in range(3)
    )
    add_feedback(db, reviewed, FeedbackTargetEnum.project)
    # Відгук організації про волонтера — не його відгук про проєкт
    add_feedback(db, reviewed_by_org, FeedbackTargetEnum.volunteer)
    sign_in(client, user_id)

    items = client.get("/api/users/me/hours").json()["items"]

    assert {item["id"]: item["has_project_feedback"] for item in items} == {
        reviewed: True,
        not_reviewed: False,
        reviewed_by_org: False,
    }


def test_hours_filtered_by_project(client: TestClient, db, make_user, make_project) -> None:
    user_id, other_id = make_user(), make_user()
    project_id = make_project()
    attendance_id = add_attendance(db, project_id, user_id, "2")
    add_attendance(db, make_project(), user_id, "3")
    add_attendance(db, project_id, other_id, "4")
    sign_in(client, user_id)

    body = client.get("/api/users/me/hours", params={"project_id": project_id}).json()

    # Лише записи цього проєкту; баланс — за всіма записами
    assert body["total"] == 1
    assert [item["id"] for item in body["items"]] == [attendance_id]
    assert body["confirmed_hours"] == "5.00"


def test_hours_filtered_by_project_without_attendance(
    client: TestClient, make_user, make_project
) -> None:
    sign_in(client, make_user())

    body = client.get("/api/users/me/hours", params={"project_id": make_project()}).json()

    assert body["total"] == 0
    assert body["items"] == []


def test_hours_keeps_hours_above_the_top_boundary(
    client: TestClient, db, make_user, make_project
) -> None:
    user_id = make_user()
    for hours in ("300", "300", "99.99"):
        add_attendance(db, make_project(), user_id, hours)
    sign_in(client, user_id)

    body = client.get("/api/users/me/hours").json()

    assert body["confirmed_hours"] == "699.99"
    assert body["experience_level"] == "pro"
    assert body["next_level"] is None
    assert body["hours_to_next_level"] is None


@pytest.mark.parametrize(
    "params", [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"project_id": 0}]
)
def test_hours_pagination_validation(client: TestClient, make_user, params: dict) -> None:
    sign_in(client, make_user())

    assert client.get("/api/users/me/hours", params=params).status_code == 422


def test_hours_require_auth(client: TestClient) -> None:
    assert client.get("/api/users/me/hours").status_code == 401


def test_hours_without_attendances(client: TestClient, make_user) -> None:
    sign_in(client, make_user())

    body = client.get("/api/users/me/hours").json()

    assert body["total"] == 0
    assert body["items"] == []
    assert body["confirmed_hours"] == "0.00"
    assert body["experience_level"] == "novice"
