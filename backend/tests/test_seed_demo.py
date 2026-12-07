"""Демо-дані (scripts/seed_demo.py): додаються один раз і проходять правила застосунку."""

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import auth
from app.models import Organization, Project, User
from app.schemas.organizations import _edrpou_check_digit
from scripts.seed_demo import ADMIN_EMAIL, demo_email, seed


def sign_in(client: TestClient, user_id: int) -> None:
    client.cookies.clear()
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


async def _counts(session) -> tuple[int, int, int]:
    return (
        await session.scalar(select(func.count()).select_from(User)),
        await session.scalar(select(func.count()).select_from(Organization)),
        await session.scalar(select(func.count()).select_from(Project)),
    )


def _user_ids(db) -> dict[str, int]:
    async def load(session) -> dict[str, int]:
        rows = await session.execute(select(User.email, User.id))
        return {email: user_id for email, user_id in rows}

    return db(load)


def test_seed_runs_once(db) -> None:
    before = db(_counts)

    assert db(seed) is True
    seeded = db(_counts)
    assert [after - was for after, was in zip(seeded, before, strict=True)] == [14, 4, 11]

    # Повторний запуск нічого не додає
    assert db(seed) is False
    assert db(_counts) == seeded


def test_seed_matches_app_rules(client: TestClient, db) -> None:
    db(seed)
    users = _user_ids(db)

    async def codes(session) -> list[str]:
        return list(await session.scalars(select(Organization.edrpou)))

    for code in db(codes):
        assert _edrpou_check_digit(code) == int(code[-1])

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

    sign_in(client, users[demo_email("kateryna")])
    assert client.get("/api/users/me").json()["parental_consent"] is True

    # Адміністратор бачить організацію на перевірці та сповіщення про неї
    sign_in(client, users[ADMIN_EMAIL])
    response = client.get("/api/admin/organizations", params={"status": "pending"})
    assert [item["name"] for item in response.json()["items"]] == ["Добрі сусіди"]
    assert [n["type"] for n in client.get("/api/notifications").json()] == [
        "organization_submitted"
    ]


def test_seed_supports_hours_demo(client: TestClient, db) -> None:
    """Подія «Прибирання берега Дніпра» минула, а участь ще не підтверджена: адміністратор
    організації (не власник) нараховує години просто на демо."""
    db(seed)
    users = _user_ids(db)

    async def shore_id(session) -> int:
        return await session.scalar(
            select(Project.id).where(Project.title == "Прибирання берега Дніпра")
        )

    project_id = db(shore_id)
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
