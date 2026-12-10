"""Демо-дані (scripts/seed_demo.py): додаються один раз, проходять правила застосунку,
мають узгоджені дати, віддають ролі справжнім акаунтам і прибираються без сліду."""

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import auth
from app.models import (
    AdminAction,
    Attendance,
    City,
    Feedback,
    GenderEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    Notification,
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    RoleEnum,
    User,
)
from app.models.project import EVENT_TIMEZONE
from app.schemas.organizations import edrpou_check_digit
from app.services.organizations import add_default_roles
from scripts.seed_demo import (
    ADMIN_EMAIL,
    DEMO_CODES,
    DEMO_EMAILS,
    UNREAD_FOR,
    SeedError,
    demo_email,
    parse_args,
    refusal,
    remove,
    seed,
)

COUNTED = (
    User,
    Organization,
    OrganizationMember,
    OrganizationRole,
    Project,
    JoinRequest,
    Attendance,
    Feedback,
    Notification,
    AdminAction,
)


def sign_in(client: TestClient, user_id: int) -> None:
    client.cookies.clear()
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


async def _counts(session) -> list[int]:
    return [await session.scalar(select(func.count()).select_from(model)) for model in COUNTED[:5]]


async def _all_counts(session) -> dict[str, int]:
    return {
        model.__tablename__: await session.scalar(select(func.count()).select_from(model))
        for model in COUNTED
    }


def _user_ids(db) -> dict[str, int]:
    async def load(session) -> dict[str, int]:
        rows = await session.execute(select(User.email, User.id))
        return {email: user_id for email, user_id in rows}

    return db(load)


def _ids_by(db, model, column) -> dict[str, int]:
    async def load(session) -> dict[str, int]:
        rows = await session.execute(select(column, model.id))
        return {key: row_id for key, row_id in rows}

    return db(load)


def _real_user(db, email: str, sub: str) -> int:
    """Справжній акаунт: увійшов через Google і зареєструвався вчора."""

    async def create(session) -> int:
        city_id = await session.scalar(select(City.id).order_by(City.id).limit(1))
        user = User(
            email=email,
            google_sub=sub,
            first_name="Справжня",
            last_name="Людина",
            phone="+380671234567",
            birth_date=date(1996, 2, 2),
            gender=GenderEnum.female,
            city_id=city_id,
            nickname=sub.replace("-", "_"),
            created_at=datetime.now(UTC) - timedelta(days=1),
            profile_completed_at=datetime.now(UTC) - timedelta(days=1),
        )
        session.add(user)
        await session.flush()
        return user.id

    return db(create)


def test_seed_runs_once(db) -> None:
    before = db(_counts)

    assert db(seed) is not None
    seeded = db(_counts)
    # Користувачі, організації, учасники організацій, ролі (по 3 вбудовані), проєкти
    assert [after - was for after, was in zip(seeded, before, strict=True)] == [14, 4, 5, 12, 11]

    # Повторний запуск нічого не додає
    assert db(seed) is None
    assert db(_counts) == seeded


def test_seed_matches_app_rules(client: TestClient, db) -> None:
    db(seed)
    users = _user_ids(db)
    organizations = _ids_by(db, Organization, Organization.name)

    async def codes(session) -> list[str]:
        return list(await session.scalars(select(Organization.edrpou)))

    assert sorted(db(codes)) == sorted(DEMO_CODES)
    for code in DEMO_CODES:
        assert edrpou_check_digit(code) == int(code[-1])

    # Каталог: лише опубліковані проєкти, що ще не завершилися
    response = client.get("/api/projects")
    assert response.status_code == 200
    assert response.json()["total"] == 5

    # Рівні за підтвердженими годинами
    for key, hours, level in (
        ("sofiia", "90.00", "interested"),
        ("nataliia", "160.00", "amateur"),
        ("dmytro", "4.00", "novice"),
    ):
        sign_in(client, users[demo_email(key)])
        profile = client.get("/api/users/me").json()
        assert (profile["confirmed_hours"], profile["experience_level"]) == (hours, level)

    # Історія годин — від новішої події до давнішої, бо й підтверджували їх у такому порядку
    sign_in(client, users[demo_email("sofiia")])
    history = client.get("/api/users/me/hours").json()["items"]
    assert [item["project"]["title"] for item in history] == [
        "Висадка дерев на Трухановому острові",
        "Ярмарок прилаштування тварин",
        "Літній табір для дітей ВПО",
    ]
    notifications = client.get("/api/notifications").json()
    assert [n["message"] for n in notifications if n["type"] == "level_up"] == [
        "Вітаємо! Ваш рівень досвіду тепер «Зацікавлений»."
    ]

    sign_in(client, users[demo_email("kateryna")])
    assert client.get("/api/users/me").json()["parental_consent"] is True

    # Адміністратор бачить організацію на перевірці; давніші заявки організацій прочитані
    sign_in(client, users[ADMIN_EMAIL])
    response = client.get("/api/admin/organizations", params={"status": "pending"})
    assert [item["name"] for item in response.json()["items"]] == ["Добрі сусіди"]
    notifications = client.get("/api/notifications").json()
    assert [n["type"] for n in notifications] == ["organization_submitted"] * 4
    unread = client.get("/api/notifications", params={"unread": True}).json()
    assert [n["payload"]["organization_id"] for n in unread] == [organizations["Добрі сусіди"]]

    # Власниця бачить у кабінеті непрочитані сповіщення про свіжі заявки на толоку
    async def pending_requests(session) -> set[int]:
        return set(
            await session.scalars(
                select(JoinRequest.id).where(
                    JoinRequest.status == JoinRequestStatusEnum.pending,
                    JoinRequest.organization_id == organizations["Зелений Київ"],
                )
            )
        )

    sign_in(client, users[demo_email("olena")])
    unread = client.get(
        "/api/notifications",
        params={
            "audience": "organization",
            "organization_id": organizations["Зелений Київ"],
            "unread": True,
        },
    ).json()
    received = {n["payload"]["join_request_id"] for n in unread}
    assert db(pending_requests) <= received
    assert len(db(pending_requests)) == 2


def test_seed_supports_hours_demo(client: TestClient, db) -> None:
    """Подія «Прибирання берега Дніпра» минула, а участь ще не підтверджена: адміністратор
    організації (не власник) нараховує години просто на демо."""
    db(seed)
    users = _user_ids(db)
    project_id = _ids_by(db, Project, Project.title)["Прибирання берега Дніпра"]

    sign_in(client, users[demo_email("maksym")])
    response = client.post(
        f"/api/projects/{project_id}/attendances",
        json={
            "entries": [
                {"user_id": users[demo_email("sofiia")]},
                {"user_id": users[demo_email("yuliia")], "hours": "0"},
            ]
        },
    )
    assert response.status_code == 201, response.text


# Понеділок о 11:00, неділя пізно ввечері, четвер одразу після півночі, субота зранку за Києвом:
# дні тижня й межі доби, на яких «наступна субота» чи «минула неділя» могли б схибити
ANCHORS = [
    datetime(2026, 12, 14, 11, 0, tzinfo=EVENT_TIMEZONE),
    datetime(2026, 12, 13, 23, 30, tzinfo=EVENT_TIMEZONE),
    datetime(2026, 12, 10, 0, 15, tzinfo=EVENT_TIMEZONE),
    datetime(2027, 3, 27, 9, 0, tzinfo=EVENT_TIMEZONE),
]


@pytest.mark.parametrize("anchor", ANCHORS, ids=lambda anchor: anchor.strftime("%a-%H%M"))
def test_seed_dates_follow_each_other(db, anchor: datetime) -> None:
    """Кожна дата йде після тієї, від якої залежить, і всі дії — до моменту показу."""
    db(lambda session: seed(session, at=anchor))

    async def check(session) -> None:
        users = {u.id: u for u in await session.scalars(select(User))}
        organizations = {o.id: o for o in await session.scalars(select(Organization))}
        projects = {p.id: p for p in await session.scalars(select(Project))}

        for user in users.values():
            assert user.created_at < user.profile_completed_at < anchor
        for org in organizations.values():
            assert users[org.created_by].created_at < org.created_at < anchor
            if org.reviewed_at:
                assert org.created_at < org.reviewed_at < anchor
        for project in projects.values():
            org = organizations[project.organization_id]
            assert org.reviewed_at < project.created_at < anchor
            start = project.starts_at.astimezone(EVENT_TIMEZONE)
            # Події — на круглий час і не серед ночі (крім нічного чергування)
            assert start.minute in (0, 30), project.title
            assert 9 <= start.hour <= 22, project.title
            if project.published_at:
                assert project.created_at <= project.published_at < project.starts_at
                assert project.published_at < anchor
            if project.cancelled_at:
                assert project.published_at < project.cancelled_at < anchor

        by_title = {p.title: p for p in projects.values()}
        upcoming = [
            "Толока в Голосіївському парку",
            "Сортування вторсировини на екостанції",
            "Вигул собак у притулку",
            "Збір кормів у торговому центрі",
            "Онлайн-репетиторство з математики для 9 класу",
            "Нічне чергування на гарячій лінії",
            "Екоквест для школярів",
        ]
        for title in upcoming:
            assert by_title[title].starts_at > anchor + timedelta(days=1), title
        shore = by_title["Прибирання берега Дніпра"]
        assert anchor - timedelta(days=8) < shore.ends_at < anchor - timedelta(hours=12)
        assert by_title["Толока в Голосіївському парку"].starts_at.weekday() == 5

        def daytime(moment: datetime) -> bool:
            return 8 <= moment.astimezone(EVENT_TIMEZONE).hour <= 22

        for request in await session.scalars(select(JoinRequest)):
            project = projects[request.project_id]
            # Люди подають і розглядають заявки вдень
            assert daytime(request.created_at), request.created_at
            assert request.reviewed_at is None or daytime(request.reviewed_at)
            assert users[request.user_id].created_at < request.created_at
            assert project.published_at < request.created_at < project.starts_at
            assert request.created_at < anchor
            if request.reviewed_at:
                assert request.created_at < request.reviewed_at <= project.starts_at
                assert request.reviewed_at < anchor
            else:
                assert anchor - UNREAD_FOR <= request.created_at

        attendances = {a.id: a for a in await session.scalars(select(Attendance))}
        for attendance in attendances.values():
            assert projects[attendance.project_id].ends_at < attendance.confirmed_at < anchor
            assert daytime(attendance.confirmed_at)
        for feedback in await session.scalars(select(Feedback)):
            assert daytime(feedback.created_at)
            assert attendances[feedback.attendance_id].confirmed_at < feedback.created_at
            assert feedback.created_at < anchor

        for notification in await session.scalars(select(Notification)):
            assert notification.created_at < anchor
            assert notification.is_read == (notification.created_at < anchor - UNREAD_FOR)

        # Неповнолітній на момент показу 16 років
        kateryna = await session.scalar(select(User).where(User.email == demo_email("kateryna")))
        today = anchor.date()
        age = today.year - kateryna.birth_date.year
        age -= (today.month, today.day) < (kateryna.birth_date.month, kateryna.birth_date.day)
        assert age == 16

    db(check)


def test_claims_give_roles_to_real_accounts(client: TestClient, db) -> None:
    olena_id = _real_user(db, "real.olena@example.org", "google-olena")
    admin_id = _real_user(db, "real.admin@example.org", "google-admin")
    sofiia_id = _real_user(db, "real.sofiia@example.org", "google-sofiia")

    result = db(
        lambda session: seed(
            session,
            claims=[
                ("olena", "Real.Olena@example.org"),
                ("admin", "real.admin@example.org"),
                ("sofiia", "real.sofiia@example.org"),
            ],
        )
    )
    assert result.granted_admin == ["real.admin@example.org"]
    users = _user_ids(db)
    assert demo_email("olena") not in users
    assert ADMIN_EMAIL not in users

    # Справжня Олена — власниця «Зеленого Києва» й бачить свіжі заявки в його кабінеті
    sign_in(client, olena_id)
    me = client.get("/api/auth/me").json()
    assert me["organization"]["name"] == "Зелений Київ"
    assert me["organization"]["role"] == OrgMemberRoleEnum.owner

    # Справжній адміністратор розглядає організацію з черги
    sign_in(client, admin_id)
    response = client.get("/api/admin/organizations", params={"status": "pending"})
    assert [item["name"] for item in response.json()["items"]] == ["Добрі сусіди"]

    # Справжня Софія — волонтерка з годинами, хоч і зареєструвалася вчора
    sign_in(client, sofiia_id)
    assert client.get("/api/users/me").json()["confirmed_hours"] == "90.00"

    # --remove лишає справжні акаунти, але прибирає з них усе демо; права адміністратора — ні
    db(remove)

    async def state(session) -> tuple[int, int, int, RoleEnum]:
        ids = [olena_id, admin_id, sofiia_id]
        return (
            await session.scalar(select(func.count()).select_from(User).where(User.id.in_(ids))),
            await session.scalar(
                select(func.count())
                .select_from(OrganizationMember)
                .where(OrganizationMember.user_id.in_(ids))
            ),
            await session.scalar(
                select(func.count()).select_from(Notification).where(Notification.user_id.in_(ids))
            ),
            await session.scalar(select(User.platform_role).where(User.id == admin_id)),
        )

    assert db(state) == (3, 0, 0, RoleEnum.admin)
    sign_in(client, sofiia_id)
    assert client.get("/api/users/me").json()["confirmed_hours"] == "0.00"


@pytest.mark.parametrize(
    ("claims", "message"),
    [
        ([("olena", "nobody@example.org")], "nobody@example.org"),
        ([("kateryna", "real@example.org")], "неповнолітня"),
        ([("olena", "real@example.org"), ("sofiia", "REAL@example.org")], "лише одну роль"),
        ([("olena", demo_email("sofiia"))], "демо-акаунти"),
    ],
)
def test_claims_are_checked_before_writing(db, claims, message: str) -> None:
    _real_user(db, "real@example.org", "google-real")
    before = db(_counts)

    with pytest.raises(SeedError, match=message):
        db(lambda session: seed(session, claims=claims))
    assert db(_counts) == before


def test_remove_leaves_other_data(db) -> None:
    """Справжня організація з учасником лишається, а все демо зникає, зокрема сповіщення
    й записи журналу адміністратора."""
    owner_id = _real_user(db, "owner@example.org", "google-owner")

    async def real_organization(session) -> None:
        city_id = await session.scalar(select(City.id).order_by(City.id).limit(1))
        organization = Organization(
            name="Справжня організація",
            email="org@example.org",
            phone="+380441112233",
            city_id=city_id,
            status=OrgStatusEnum.pending,
            created_by=owner_id,
        )
        roles = add_default_roles(organization)
        organization.members.append(
            OrganizationMember(user_id=owner_id, role=roles[OrgMemberRoleEnum.owner])
        )
        session.add(organization)

    db(real_organization)
    before = db(_all_counts)

    db(seed)
    assert db(_all_counts) != before
    removed = db(remove)
    assert (removed.users, removed.organizations, removed.projects) == (14, 4, 11)
    assert db(_all_counts) == before

    async def leftovers(session) -> tuple[int, int]:
        return (
            await session.scalar(
                select(func.count()).select_from(User).where(User.email.in_(DEMO_EMAILS))
            ),
            await session.scalar(
                select(func.count())
                .select_from(Organization)
                .where(Organization.edrpou.in_(DEMO_CODES))
            ),
        )

    assert db(leftovers) == (0, 0)
    # Після прибирання можна засіяти знову
    assert db(seed) is not None


def test_server_needs_explicit_flag() -> None:
    assert refusal(parse_args([]), dev_login=True) is None
    assert "--server" in refusal(parse_args([]), dev_login=False)
    assert refusal(parse_args(["--server"]), dev_login=False) is None
    assert refusal(parse_args(["--remove"]), dev_login=False) is None


def test_arguments() -> None:
    args = parse_args(["--at", "2026-12-14 11:00", "--as", "olena=Name@Gmail.com"])
    # Без часового поясу — київський час (взимку UTC+2)
    assert args.at.astimezone(UTC) == datetime(2026, 12, 14, 9, 0, tzinfo=UTC)
    assert args.claims == [("olena", "Name@Gmail.com")]

    for argv in (
        ["--at", "14 грудня"],
        ["--as", "olena"],
        ["--as", "nobody=name@gmail.com"],
        ["--remove", "--at", "2026-12-14 11:00"],
    ):
        with pytest.raises(SystemExit):
            parse_args(argv)
    assert parse_args([]).at is None
