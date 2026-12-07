"""Видалення акаунта: DELETE /api/users/me (R-05, NF-08)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app import auth
from app.db import violated_constraint
from app.models import (
    Attendance,
    City,
    Feedback,
    FeedbackTargetEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    LoginEvent,
    LoginMethodEnum,
    Notification,
    NotificationTypeEnum,
    Organization,
    OrganizationIgnoredUser,
    OrganizationMember,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    RoleEnum,
    User,
)
from app.notifications import create_notification
from app.routers import auth as auth_router
from app.services import stats as stats_service
from tests.conftest import GOOGLE_CLAIMS, add_org_member, error_type, org_member

NOW = datetime.now(UTC).replace(microsecond=0)
EMAIL = "taras@example.com"


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def delete_account(client: TestClient, email: str = EMAIL):
    return client.request("DELETE", "/api/users/me", json={"email": email})


def clears_session_cookie(response) -> bool:
    return any(
        cookie.startswith('session=""') and "Max-Age=0" in cookie and "Path=/api" in cookie
        for cookie in response.headers.get_list("set-cookie")
    )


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

    def make(*, email: str | None = None, google_sub: str | None = None) -> int:
        n = next(counter)

        async def create(session) -> int:
            user = User(
                google_sub=google_sub or f"deletion-google-{n}",
                email=email or f"deletion_{n}@example.com",
                first_name="Тарас",
                last_name="Шевченко",
                nickname=f"deletion_{n}",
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
def volunteer_id(make_user) -> int:
    # Той самий Google-акаунт, що й у GOOGLE_CLAIMS: перевіряємо повторний вхід
    return make_user(email=EMAIL, google_sub=GOOGLE_CLAIMS["sub"])


@pytest.fixture
def make_org(db, city_id: int, make_user):
    counter = iter(range(1, 1000))

    def make(owner_id: int | None = None) -> tuple[int, int]:
        n = next(counter)
        owner_id = owner_id or make_user()

        async def create(session) -> tuple[int, int]:
            org = Organization(
                name=f"Фонд видалення {n}",
                email=f"deletion_org_{n}@example.com",
                phone="+380679998877",
                city_id=city_id,
                status=OrgStatusEnum.approved,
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
    def make(
        organization_id: int,
        *,
        starts_at: datetime,
        status: ProjectStatusEnum = ProjectStatusEnum.published,
    ) -> int:
        async def create(session) -> int:
            project = Project(
                organization_id=organization_id,
                title="Прибирання парку",
                description="Опис",
                starts_at=starts_at,
                ends_at=starts_at + timedelta(hours=3),
                is_online=True,
                capacity=10,
                volunteer_hours=Decimal("2"),
                categories=["ecology"],
                status=status,
                published_at=NOW - timedelta(days=10),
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
) -> int:
    async def create(session) -> int:
        request = JoinRequest(
            user_id=user_id,
            organization_id=org_id,
            project_id=project_id,
            target=JoinRequestTargetEnum.project
            if project_id
            else JoinRequestTargetEnum.organization,
            status=status,
        )
        session.add(request)
        await session.flush()
        return request.id

    return db(create)


def count(db, statement) -> int:
    async def run(session) -> int:
        return await session.scalar(statement)

    return db(run)


def get_user(db, user_id: int) -> User:
    return db(lambda session: session.get(User, user_id, populate_existing=True))


def request_statuses(db, user_id: int) -> dict[int, JoinRequestStatusEnum]:
    async def run(session) -> dict[int, JoinRequestStatusEnum]:
        rows = await session.execute(
            select(JoinRequest.id, JoinRequest.status).where(JoinRequest.user_id == user_id)
        )
        return {request_id: status for request_id, status in rows}

    return db(run)


def cancelled_notifications(db, user_id: int) -> list[Notification]:
    async def run(session) -> list[Notification]:
        rows = await session.scalars(
            select(Notification).where(
                Notification.user_id == user_id,
                Notification.type == NotificationTypeEnum.join_request_cancelled,
            )
        )
        return list(rows)

    return db(run)


def test_requires_session(client: TestClient) -> None:
    assert delete_account(client).status_code == 401


def test_requires_email_confirmation(client: TestClient, db, volunteer_id: int) -> None:
    sign_in(client, volunteer_id)

    response = delete_account(client, "someone@example.com")

    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert error["type"] == "account_deletion_not_confirmed"
    assert error["loc"] == ["body", "email"]
    assert get_user(db, volunteer_id).deleted_at is None


@pytest.mark.parametrize("body", [{}, {"email": ""}, {"email": EMAIL, "extra": 1}])
def test_rejects_invalid_body(client: TestClient, db, volunteer_id: int, body: dict) -> None:
    sign_in(client, volunteer_id)

    response = client.request("DELETE", "/api/users/me", json=body)

    assert response.status_code == 422
    assert get_user(db, volunteer_id).deleted_at is None


def test_owner_cannot_delete_account(client: TestClient, db, volunteer_id: int, make_org) -> None:
    make_org(volunteer_id)
    sign_in(client, volunteer_id)

    response = delete_account(client)

    assert response.status_code == 409
    assert error_type(response) == "owner_cannot_delete_account"
    assert get_user(db, volunteer_id).deleted_at is None


def test_deletion_flags_and_anonymises_account(
    client: TestClient, db, volunteer_id: int, make_org
) -> None:
    org_id, owner_id = make_org()
    other_org_id, _ = make_org()

    async def prepare(session) -> None:
        await add_org_member(session, org_id, volunteer_id, OrgMemberRoleEnum.member)
        user = await session.get(User, volunteer_id)
        user.platform_role = RoleEnum.admin
        user.patronymic = "Григорович"
        user.bio = "Пишіть у телеграм"
        create_notification(
            session, volunteer_id, NotificationTypeEnum.hours_credited, "Години", "Зараховано"
        )
        session.add(LoginEvent(user_id=volunteer_id, method=LoginMethodEnum.google, ip="1.2.3.4"))
        session.add(
            OrganizationIgnoredUser(
                organization_id=other_org_id, user_id=volunteer_id, ignored_by=owner_id
            )
        )

    db(prepare)
    org_request = add_request(db, other_org_id, volunteer_id)
    sign_in(client, volunteer_id)

    # Пошту порівнюємо без урахування регістру й пробілів довкола
    response = delete_account(client, "  TARAS@Example.com ")

    assert response.status_code == 204
    assert clears_session_cookie(response)
    user = get_user(db, volunteer_id)
    assert user.deleted_at is not None
    assert user.google_sub is None
    assert user.email == f"deleted-{volunteer_id}@deleted.invalid"
    assert (user.first_name, user.last_name) == (None, "Видалений користувач")
    for field in ("patronymic", "nickname", "phone", "birth_date", "city_id", "bio"):
        assert getattr(user, field) is None, field
    assert user.platform_role is RoleEnum.user
    # Вихід з організацій; сповіщення й позначки «ігнорувати» про нього прибрано
    assert count(db, select(func.count()).where(OrganizationMember.user_id == volunteer_id)) == 0
    assert count(db, select(func.count()).where(Notification.user_id == volunteer_id)) == 0
    assert (
        count(db, select(func.count()).where(OrganizationIgnoredUser.user_id == volunteer_id)) == 0
    )
    assert request_statuses(db, volunteer_id) == {org_request: JoinRequestStatusEnum.cancelled}
    # Журнал входів лишається для статистики, але без IP
    [ip] = db(
        lambda session: session.scalars(
            select(LoginEvent.ip).where(LoginEvent.user_id == volunteer_id)
        )
    )
    assert ip is None
    # Організація без цього учасника живе далі
    assert count(db, select(func.count()).where(Organization.id == org_id)) == 1


def test_sessions_of_deleted_account_stop_working(
    client: TestClient, db, volunteer_id: int
) -> None:
    sign_in(client, volunteer_id)
    token = client.cookies.get("session")
    assert delete_account(client).status_code == 204

    # Той самий токен, як на іншому пристрої, де сесія лишилася
    client.cookies.set("session", token, path="/api")

    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/users/me").status_code == 401
    assert client.patch("/api/users/me", json={"bio": "Повернувся"}).status_code == 401
    assert delete_account(client).status_code == 401
    # Відкриті ендпоінти бачать такого користувача гостем
    assert client.get("/api/projects").status_code == 200
    assert get_user(db, volunteer_id).bio is None


def test_hours_and_reviews_stay_with_anonymised_user(
    client: TestClient, db, volunteer_id: int, make_org, make_project
) -> None:
    org_id, owner_id = make_org()
    project_id = make_project(org_id, starts_at=NOW - timedelta(days=3))
    add_request(
        db, org_id, volunteer_id, project_id=project_id, status=JoinRequestStatusEnum.accepted
    )

    async def attend(session) -> int:
        attendance = Attendance(
            project_id=project_id, user_id=volunteer_id, hours=Decimal("3"), confirmed_by=owner_id
        )
        session.add(attendance)
        await session.flush()
        session.add_all(
            [
                Feedback(
                    attendance_id=attendance.id,
                    target=FeedbackTargetEnum.project,
                    author_id=volunteer_id,
                    rating=5,
                ),
                Feedback(
                    attendance_id=attendance.id,
                    target=FeedbackTargetEnum.volunteer,
                    author_id=owner_id,
                    rating=4,
                ),
            ]
        )
        return attendance.id

    attendance_id = db(attend)
    sign_in(client, volunteer_id)
    assert delete_account(client).status_code == 204

    attendance = db(lambda session: session.get(Attendance, attendance_id, populate_existing=True))
    assert (attendance.user_id, attendance.hours) == (volunteer_id, Decimal("3"))
    assert (
        count(
            db,
            select(func.count()).where(
                Feedback.attendance_id == attendance_id,
                Feedback.target == FeedbackTargetEnum.project,
                Feedback.author_id == volunteer_id,
            ),
        )
        == 1
    )
    # Схвалена заявка на минулий проєкт лишається записом про участь, але без імені
    assert set(request_statuses(db, volunteer_id).values()) == {JoinRequestStatusEnum.accepted}
    sign_in(client, owner_id)
    participants = client.get(f"/api/projects/{project_id}/join-requests?status=accepted")
    assert participants.status_code == 200
    [participant] = participants.json()
    assert participant["user"]["id"] == volunteer_id
    assert participant["user"]["first_name"] is None
    assert participant["user"]["last_name"] == "Видалений користувач"
    assert participant["user"]["nickname"] is None
    # Картки й відгуків видаленого акаунта більше немає
    assert client.get(f"/api/users/{volunteer_id}/card").status_code == 404
    assert client.get(f"/api/users/{volunteer_id}/feedbacks").status_code == 404


def test_hours_can_be_credited_after_deletion_without_notifications(
    client: TestClient, db, volunteer_id: int, make_org, make_project
) -> None:
    org_id, owner_id = make_org()
    # Подія вже скінчилася, а організатор ще не підтвердив участь
    project_id = make_project(org_id, starts_at=NOW - timedelta(days=1))
    add_request(
        db, org_id, volunteer_id, project_id=project_id, status=JoinRequestStatusEnum.accepted
    )
    sign_in(client, volunteer_id)
    assert delete_account(client).status_code == 204

    sign_in(client, owner_id)
    response = client.post(
        f"/api/projects/{project_id}/attendances",
        json={"entries": [{"user_id": volunteer_id, "hours": "2"}]},
    )
    assert response.status_code == 201
    [attendance] = response.json()
    corrected = client.patch(
        f"/api/projects/{project_id}/attendances/{volunteer_id}", json={"hours": "3"}
    )
    assert corrected.status_code == 200

    # Ні особистих сповіщень видаленому акаунту, ні запрошення відгукнутися про нього
    assert count(db, select(func.count()).where(Notification.user_id == volunteer_id)) == 0
    assert (
        count(
            db,
            select(func.count()).where(
                Notification.type == NotificationTypeEnum.volunteer_review_available
            ),
        )
        == 0
    )
    feedback = client.post(
        f"/api/attendances/{attendance['id']}/feedback", json={"target": "volunteer", "rating": 5}
    )
    assert feedback.status_code == 409
    assert error_type(feedback) == "attendance_volunteer_deleted"


def test_organizers_learn_about_cancelled_upcoming_requests(
    client: TestClient, db, volunteer_id: int, make_org, make_project
) -> None:
    org_id, owner_id = make_org()
    upcoming = {
        make_project(org_id, starts_at=NOW + timedelta(days=5)): JoinRequestStatusEnum.pending,
        make_project(
            org_id, starts_at=NOW + timedelta(days=6), status=ProjectStatusEnum.hidden
        ): JoinRequestStatusEnum.accepted,
    }
    expected: dict[int, JoinRequestStatusEnum] = {}
    for project_id, status in upcoming.items():
        request_id = add_request(db, org_id, volunteer_id, project_id=project_id, status=status)
        expected[request_id] = JoinRequestStatusEnum.cancelled
    # Без сповіщень: подія вже почалася, проєкт скасовано, заявку вже скасовано чи відхилено
    for starts_at, project_status, status, after in (
        (-1, ProjectStatusEnum.published, JoinRequestStatusEnum.accepted, None),
        (-1, ProjectStatusEnum.published, JoinRequestStatusEnum.pending, "cancelled"),
        (5, ProjectStatusEnum.cancelled, JoinRequestStatusEnum.accepted, None),
        (5, ProjectStatusEnum.cancelled, JoinRequestStatusEnum.pending, "cancelled"),
        (7, ProjectStatusEnum.published, JoinRequestStatusEnum.cancelled, None),
        (7, ProjectStatusEnum.published, JoinRequestStatusEnum.rejected, None),
    ):
        project_id = make_project(
            org_id, starts_at=NOW + timedelta(days=starts_at), status=project_status
        )
        request_id = add_request(db, org_id, volunteer_id, project_id=project_id, status=status)
        expected[request_id] = JoinRequestStatusEnum(after) if after else status
    sign_in(client, volunteer_id)

    assert delete_account(client).status_code == 204

    assert request_statuses(db, volunteer_id) == expected
    notifications = cancelled_notifications(db, owner_id)
    assert sorted(n.payload["project_id"] for n in notifications) == sorted(upcoming)
    for notification in notifications:
        assert notification.audience_organization_id == org_id
        assert notification.payload["organization_id"] == org_id
        assert "видалив акаунт" in notification.message


def test_deleted_accounts_are_not_counted_as_users(
    client: TestClient, make_user, volunteer_id: int
) -> None:
    make_user()
    before = client.get("/api/stats").json()["volunteers_count"]
    sign_in(client, volunteer_id)
    assert delete_account(client).status_code == 204

    # Публічна статистика кешується в пам'яті процесу
    stats_service.clear_public_stats_cache()
    assert client.get("/api/stats").json()["volunteers_count"] == before - 1


def test_active_user_requires_phone_and_birth_date(db, volunteer_id: int) -> None:
    async def clear_phone(session) -> str | None:
        user = await session.get(User, volunteer_id)
        with pytest.raises(IntegrityError) as error:
            async with session.begin_nested():
                user.phone = None
                await session.flush()
        return violated_constraint(error.value)

    assert db(clear_phone) == "ck_users_active_user_details"


def test_signing_in_again_creates_new_empty_profile(
    client: TestClient, db, google_returns, city_id: int, volunteer_id: int, make_org, make_project
) -> None:
    org_id, _ = make_org()
    project_id = make_project(org_id, starts_at=NOW - timedelta(days=3))

    async def attend(session) -> None:
        session.add(Attendance(project_id=project_id, user_id=volunteer_id, hours=Decimal("3")))

    db(attend)
    sign_in(client, volunteer_id)
    assert delete_account(client).status_code == 204

    google_returns(GOOGLE_CLAIMS)
    response = client.get("/api/auth/google/callback?code=abc&state=xyz", follow_redirects=False)

    assert response.status_code == 302
    assert response.headers["location"] == auth_router.REGISTRATION_URL

    registered = client.post(
        "/api/auth/register",
        json={
            "first_name": "Тарас",
            "last_name": "Шевченко",
            "phone": "+380671234567",
            "birth_date": "1990-03-09",
            "city_id": city_id,
            "terms_consent": True,
            "personal_data_consent": True,
        },
    )
    assert registered.status_code == 201
    new_id = registered.json()["id"]
    assert new_id != volunteer_id
    # Та сама пошта знову вільна для нового акаунта
    assert registered.json()["email"] == EMAIL

    sign_in(client, new_id)
    profile = client.get("/api/users/me").json()
    # Години старого акаунта лишилися при ньому й до нового профілю не переходять
    assert profile["confirmed_hours"] == "0.00"
    assert profile["bio"] is None
