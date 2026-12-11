"""Середня оцінка й відгуки організації (задача 512)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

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
from tests.conftest import org_member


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

    def make(first_name: str | None = "Тарас", last_name: str = "Шевченко") -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=f"google-{n}",
                email=f"user{n}@example.com",
                first_name=first_name,
                last_name=last_name,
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
def make_org(db, make_user, city_id: int):
    def make(status: OrgStatusEnum = OrgStatusEnum.approved, name: str = "Добрі справи") -> int:
        owner = make_user()

        async def create(session) -> int:
            organization = Organization(
                name=name,
                email="info@dobri.org.ua",
                phone="+380671234567",
                city_id=city_id,
                status=status,
                created_by=owner,
            )
            organization.members.append(org_member(organization, owner, OrgMemberRoleEnum.owner))
            session.add(organization)
            await session.flush()
            return organization.id

        return db(create)

    return make


@pytest.fixture
def make_project(db, city_id: int):
    counter = iter(range(1, 1000))

    def make(organization_id: int, status: ProjectStatusEnum = ProjectStatusEnum.completed) -> int:
        n = next(counter)
        start = datetime.now(UTC) - timedelta(days=10 + n)

        async def create(session) -> int:
            project = Project(
                organization_id=organization_id,
                title=f"Проєкт {n}",
                description="Опис",
                starts_at=start,
                ends_at=start + timedelta(hours=3),
                is_online=False,
                city_id=city_id,
                address="вул. Городоцька, 1",
                capacity=10,
                volunteer_hours=Decimal("3"),
                status=status,
                published_at=datetime.now(UTC),
            )
            session.add(project)
            await session.flush()
            return project.id

        return db(create)

    return make


@pytest.fixture
def add_feedback(db, make_user):
    """Участь волонтера в проєкті й відгук; created_at зростає в порядку виклику."""
    order = iter(range(1, 1000))

    def add(
        project_id: int,
        rating: int,
        *,
        target: FeedbackTargetEnum = FeedbackTargetEnum.project,
        author_id: int | None = None,
        comment: str | None = None,
    ) -> int:
        volunteer_id = author_id or make_user()
        n = next(order)

        async def create(session) -> int:
            attendance = Attendance(project_id=project_id, user_id=volunteer_id, hours=Decimal(3))
            session.add(attendance)
            await session.flush()
            feedback = Feedback(
                attendance_id=attendance.id,
                target=target,
                author_id=volunteer_id,
                rating=rating,
                comment=comment,
                created_at=datetime.now(UTC) + timedelta(seconds=n),
            )
            session.add(feedback)
            await session.flush()
            return feedback.id

        return db(create)

    return add


def list_item(client: TestClient, organization_id: int) -> dict:
    items = client.get("/api/organizations").json()["items"]
    [item] = [item for item in items if item["id"] == organization_id]
    return item


# --- Середня оцінка в списку й на сторінці ---


def test_rating_in_list_and_detail(
    client: TestClient, make_org, make_project, add_feedback
) -> None:
    org_id = make_org()
    first, second = make_project(org_id), make_project(org_id, ProjectStatusEnum.published)
    add_feedback(first, 5)
    add_feedback(first, 4)
    add_feedback(second, 4)

    item = list_item(client, org_id)
    detail = client.get(f"/api/organizations/{org_id}").json()

    assert (item["average_rating"], item["reviews_count"]) == (4.33, 3)
    assert (detail["average_rating"], detail["reviews_count"]) == (4.33, 3)


def test_organization_without_reviews_has_null_rating(client: TestClient, make_org) -> None:
    org_id = make_org()

    item = list_item(client, org_id)
    detail = client.get(f"/api/organizations/{org_id}").json()

    # null, а не 0: «немає оцінок» і «оцінка 0» — різні речі
    assert (item["average_rating"], item["reviews_count"]) == (None, 0)
    assert (detail["average_rating"], detail["reviews_count"]) == (None, 0)


def test_only_volunteer_reviews_of_visible_projects_count(
    client: TestClient, make_org, make_project, add_feedback
) -> None:
    org_id = make_org()
    visible = make_project(org_id)
    hidden = make_project(org_id, ProjectStatusEnum.hidden)
    add_feedback(visible, 2)
    # Відгук прихованого проєкту й відгук організації про волонтера не рахуються
    add_feedback(hidden, 5)
    add_feedback(visible, 5, target=FeedbackTargetEnum.volunteer)

    item = list_item(client, org_id)

    assert (item["average_rating"], item["reviews_count"]) == (2.0, 1)


def test_review_stops_counting_when_hours_are_corrected_to_zero(
    client: TestClient, db, make_org, make_project, add_feedback
) -> None:
    org_id = make_org()
    project_id = make_project(org_id)
    no_show_review = add_feedback(project_id, 1)
    add_feedback(project_id, 5)

    async def set_hours(session, hours: str) -> None:
        feedback = await session.get(Feedback, no_show_review)
        attendance = await session.get(Attendance, feedback.attendance_id)
        attendance.hours = Decimal(hours)

    # Організатор виправив години на 0: волонтер не прийшов, тож його відгук не рахується
    db(lambda session: set_hours(session, "0"))

    item = list_item(client, org_id)
    feedbacks = client.get(f"/api/organizations/{org_id}/feedbacks").json()
    project_feedbacks = client.get(f"/api/projects/{project_id}/feedbacks").json()
    assert (item["average_rating"], item["reviews_count"]) == (5.0, 1)
    assert (feedbacks["average_rating"], feedbacks["total"]) == (5.0, 1)
    assert feedbacks["rating_distribution"]["1"] == 0
    assert [review["rating"] for review in feedbacks["items"]] == [5]
    assert (project_feedbacks["average_rating"], project_feedbacks["total"]) == (5.0, 1)

    # Години повернули — відгук знову враховується
    db(lambda session: set_hours(session, "2"))
    assert list_item(client, org_id)["reviews_count"] == 2


def test_ratings_are_per_organization(
    client: TestClient, make_org, make_project, add_feedback
) -> None:
    first_org, second_org = make_org(), make_org(name="Інший фонд")
    add_feedback(make_project(first_org), 5)
    add_feedback(make_project(second_org), 1)

    assert list_item(client, first_org)["average_rating"] == 5.0
    assert list_item(client, second_org)["average_rating"] == 1.0


# --- Відгуки організації ---


def test_organization_feedbacks_list(
    client: TestClient, make_user, make_org, make_project, add_feedback
) -> None:
    org_id = make_org()
    project_id = make_project(org_id)
    author_id = make_user("Олена", "Пчілка")
    older = add_feedback(project_id, 3, author_id=author_id, comment="Добре")
    newer = add_feedback(project_id, 5)

    page = client.get(f"/api/organizations/{org_id}/feedbacks").json()

    assert (page["average_rating"], page["total"]) == (4.0, 2)
    assert [item["id"] for item in page["items"]] == [newer, older]
    item = page["items"][1]
    assert item["rating"] == 3
    assert item["comment"] == "Добре"
    # Відгуки з різних проєктів, тож кожен — зі своїм проєктом (лише id і назва)
    assert set(item["project"]) == {"id", "title"}
    assert item["project"]["id"] == project_id
    # Проєкт завершений, але його сторінка публічна: за назвою у відгуку є що відкрити
    assert client.get(f"/api/projects/{project_id}").status_code == 200
    # Автор лише іменем з ініціалом: без id, нікнейма й контактів
    assert item["author"] == {"name": "Олена П."}


def test_organization_feedbacks_pagination(
    client: TestClient, make_org, make_project, add_feedback
) -> None:
    org_id = make_org()
    project_id = make_project(org_id)
    ids = [add_feedback(project_id, rating) for rating in (1, 2, 3)]

    page = client.get(f"/api/organizations/{org_id}/feedbacks", params={"limit": 2, "offset": 2})

    body = page.json()
    assert (body["total"], body["average_rating"]) == (3, 2.0)
    assert [item["id"] for item in body["items"]] == [ids[0]]


def test_organization_feedbacks_exclude_hidden_projects_and_volunteer_reviews(
    client: TestClient, make_org, make_project, add_feedback
) -> None:
    org_id = make_org()
    visible = make_project(org_id)
    kept = add_feedback(visible, 4)
    add_feedback(make_project(org_id, ProjectStatusEnum.hidden), 1)
    add_feedback(visible, 1, target=FeedbackTargetEnum.volunteer)

    page = client.get(f"/api/organizations/{org_id}/feedbacks").json()

    assert [item["id"] for item in page["items"]] == [kept]
    assert page["total"] == 1


def test_deleted_author_keeps_review_without_name(
    client: TestClient, db, make_user, make_org, make_project, add_feedback
) -> None:
    org_id = make_org()
    author_id = make_user()
    add_feedback(make_project(org_id), 4, author_id=author_id)

    async def delete_author(session) -> None:
        await session.execute(delete(User).where(User.id == author_id))

    db(delete_author)

    [item] = client.get(f"/api/organizations/{org_id}/feedbacks").json()["items"]

    assert item["author"] is None
    assert item["rating"] == 4


@pytest.mark.parametrize(
    "org_status", [OrgStatusEnum.pending, OrgStatusEnum.rejected, OrgStatusEnum.blocked]
)
def test_feedbacks_of_not_approved_organization_are_404(
    client: TestClient, make_org, org_status
) -> None:
    org_id = make_org(org_status)

    assert client.get(f"/api/organizations/{org_id}/feedbacks").status_code == 404


def test_feedbacks_of_unknown_organization_are_404(client: TestClient) -> None:
    assert client.get("/api/organizations/999999999/feedbacks").status_code == 404


# --- Години й волонтери ---


def add_attendance(db, project_id: int, user_id: int | None, hours: str) -> None:
    async def create(session) -> None:
        session.add(Attendance(project_id=project_id, user_id=user_id, hours=Decimal(hours)))

    db(create)


def test_volunteer_hours_and_volunteers(
    client: TestClient, db, make_user, make_org, make_project
) -> None:
    org_id = make_org()
    first, second = make_project(org_id), make_project(org_id, ProjectStatusEnum.published)
    regular, other = make_user(), make_user()
    add_attendance(db, first, regular, "3")
    # Той самий волонтер в іншому проєкті — одна людина
    add_attendance(db, second, regular, "2.5")
    add_attendance(db, second, other, "1")
    # Знеособлений запис (акаунт видалено): години лишаються, людини немає
    add_attendance(db, second, None, "4")
    # 0 годин — не прийшов: ні годин, ні участі
    add_attendance(db, first, make_user(), "0")
    # Прихований проєкт не рахується
    add_attendance(db, make_project(org_id, ProjectStatusEnum.hidden), make_user(), "10")

    item = list_item(client, org_id)
    detail = client.get(f"/api/organizations/{org_id}").json()

    assert (item["volunteer_hours"], item["volunteers_count"]) == ("10.50", 2)
    assert (detail["volunteer_hours"], detail["volunteers_count"]) == ("10.50", 2)


def test_organization_without_participation(client: TestClient, make_org) -> None:
    org_id = make_org()

    item = list_item(client, org_id)

    assert (item["volunteer_hours"], item["volunteers_count"]) == ("0.00", 0)


# --- Розподіл оцінок ---


def test_rating_distribution(client: TestClient, make_org, make_project, add_feedback) -> None:
    org_id = make_org()
    project_id = make_project(org_id)
    for rating in (5, 5, 4, 1):
        add_feedback(project_id, rating)
    add_feedback(make_project(org_id, ProjectStatusEnum.hidden), 2)
    add_feedback(project_id, 3, target=FeedbackTargetEnum.volunteer)

    page = client.get(f"/api/organizations/{org_id}/feedbacks", params={"limit": 1}).json()

    # Розподіл — за всіма відгуками, а не лише за сторінкою; ключі є для кожної оцінки
    assert page["rating_distribution"] == {"1": 1, "2": 0, "3": 0, "4": 1, "5": 2}
    assert page["total"] == 4


def test_rating_distribution_without_reviews(client: TestClient, make_org) -> None:
    org_id = make_org()

    page = client.get(f"/api/organizations/{org_id}/feedbacks").json()

    assert page["rating_distribution"] == {"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}
    assert (page["average_rating"], page["total"], page["items"]) == (None, 0, [])
