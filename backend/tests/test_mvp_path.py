"""Наскрізний шлях MVP через API (SCRUM-188): від реєстрації до взаємних відгуків.

Кроки ті самі, що в демо: організатор і волонтер реєструються, організатор створює
організацію, адміністратор її схвалює, організатор публікує проєкт, волонтер знаходить його
в каталозі й подає заявку, організатор її приймає, після події нараховує години, а потім
обидві сторони залишають відгуки. Перевіряються й сповіщення кожного кроку.
"""

from datetime import UTC, date, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select, update

from app import auth
from app.models import City, Project, RoleEnum, User

STARTS_AT = datetime.now(UTC).replace(microsecond=0) + timedelta(days=7)


def sign_in(client: TestClient, user_id: int) -> None:
    client.cookies.clear()
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


def register(client: TestClient, google_returns, city_id: int, sub: str, **form) -> int:
    """Вхід через Google і анкета реєстрації; повертає id нового користувача."""
    client.cookies.clear()
    google_returns(
        {
            "sub": sub,
            "email": f"{sub}@example.com",
            "email_verified": True,
            "given_name": form["first_name"],
            "family_name": form["last_name"],
        }
    )
    response = client.get("/api/auth/google/callback?code=abc&state=xyz")
    assert response.status_code == 302
    response = client.post(
        "/api/auth/register",
        json={
            "phone": "+380671234567",
            "birth_date": "1995-05-17",
            "city_id": city_id,
            "terms_consent": True,
            "personal_data_consent": True,
            **form,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def notification_types(client: TestClient, user_id: int) -> list[str]:
    sign_in(client, user_id)
    response = client.get("/api/notifications")
    assert response.status_code == 200
    return sorted(notification["type"] for notification in response.json())


def test_mvp_path(client: TestClient, db, google_returns) -> None:
    async def find_city_and_create_admin(session) -> tuple[int, int]:
        # Міста заливає міграція
        city_id = await session.scalar(select(City.id).where(City.name == "Київ"))
        admin = User(
            email="admin@example.com",
            first_name="Марина",
            last_name="Адміністраторка",
            phone="+380671234500",
            birth_date=date(1990, 1, 1),
            city_id=city_id,
            platform_role=RoleEnum.admin,
        )
        session.add(admin)
        await session.flush()
        return city_id, admin.id

    city_id, admin_id = db(find_city_and_create_admin)

    # 1. Реєстрація організатора й волонтера
    organizer_id = register(
        client, google_returns, city_id, "organizer", first_name="Олена", last_name="Коваль"
    )
    volunteer_id = register(
        client, google_returns, city_id, "volunteer", first_name="Софія", last_name="Лисенко"
    )

    # 2. Організатор створює організацію: вона чекає на перевірку
    sign_in(client, organizer_id)
    response = client.post(
        "/api/organizations",
        json={
            "name": "Зелений Київ",
            "email": "eco@example.com",
            "phone": "+380441234567",
            "city_id": city_id,
            "edrpou": "43721194",
        },
    )
    assert response.status_code == 201, response.text
    organization = response.json()
    assert organization["status"] == "pending"
    assert notification_types(client, admin_id) == ["organization_submitted"]

    # 3. Адміністратор схвалює організацію
    sign_in(client, admin_id)
    response = client.post(
        f"/api/admin/organizations/{organization['id']}/review", json={"decision": "approved"}
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "approved"

    # 4. Організатор публікує проєкт
    sign_in(client, organizer_id)
    response = client.post(
        "/api/projects",
        json={
            "title": "Толока в Голосіївському парку",
            "description": "Прибираємо стежки й галявини",
            "starts_at": STARTS_AT.isoformat(),
            "ends_at": (STARTS_AT + timedelta(hours=4)).isoformat(),
            "is_online": False,
            "city_id": city_id,
            "address": "Голосіївський парк",
            "capacity": 10,
            # Більше за межу рівня «Новачок» (50 год): одне нарахування підвищує рівень
            "volunteer_hours": "60",
            "categories": ["ecology"],
        },
    )
    assert response.status_code == 201, response.text
    project_id = response.json()["id"]
    assert response.json()["status"] == "published"

    # 5. Гість знаходить проєкт у каталозі пошуком
    client.cookies.clear()
    response = client.get("/api/projects", params={"search": "голосіївському"})
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [project_id]

    # 6. Волонтер подає заявку, організатор її приймає
    sign_in(client, volunteer_id)
    response = client.post(
        f"/api/projects/{project_id}/join-requests", json={"message": "Хочу допомогти"}
    )
    assert response.status_code == 201, response.text
    join_request_id = response.json()["id"]

    sign_in(client, organizer_id)
    response = client.patch(f"/api/join-requests/{join_request_id}", json={"status": "accepted"})
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "accepted"

    # 7. Подія минула (у тесті зсуваємо її в минуле), організатор нараховує години
    async def move_to_past(session) -> None:
        starts_at = datetime.now(UTC) - timedelta(days=1)
        await session.execute(
            update(Project)
            .where(Project.id == project_id)
            .values(starts_at=starts_at, ends_at=starts_at + timedelta(hours=4))
        )

    db(move_to_past)
    response = client.post(
        f"/api/projects/{project_id}/attendances", json={"entries": [{"user_id": volunteer_id}]}
    )
    assert response.status_code == 201, response.text
    [attendance] = response.json()
    assert attendance["hours"] == "60.00"

    # 8. Години й рівень у профілі волонтера
    sign_in(client, volunteer_id)
    profile = client.get("/api/users/me").json()
    assert profile["confirmed_hours"] == "60.00"
    assert profile["experience_level"] == "interested"

    # 9. Взаємні відгуки
    response = client.post(
        f"/api/attendances/{attendance['id']}/feedback", json={"target": "project", "rating": 5}
    )
    assert response.status_code == 201, response.text

    sign_in(client, organizer_id)
    response = client.post(
        f"/api/attendances/{attendance['id']}/feedback",
        json={"target": "volunteer", "rating": 5, "comment": "Дякуємо!"},
    )
    assert response.status_code == 201, response.text

    client.cookies.clear()
    response = client.get(f"/api/projects/{project_id}/feedbacks")
    assert response.status_code == 200
    assert [item["rating"] for item in response.json()["items"]] == [5]

    # 10. Сповіщення кожного кроку
    assert notification_types(client, organizer_id) == [
        "join_request_received",
        "organization_approved",
    ]
    assert notification_types(client, volunteer_id) == [
        "hours_credited",
        "join_request_accepted",
        "level_up",
        "review_available",
    ]
