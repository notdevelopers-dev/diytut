from datetime import date, timedelta
from unittest.mock import ANY

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models import City, LoginEvent, LoginMethodEnum, User
from app.schemas.users import today_kyiv
from app.services import users as users_service
from tests.conftest import GOOGLE_CLAIMS, error_type


@pytest.fixture
def city_id(db) -> int:
    async def create(session) -> int:
        city = City(name="Львів", region="Львівська")
        session.add(city)
        await session.flush()
        return city.id

    return db(create)


@pytest.fixture
def form(city_id: int) -> dict:
    return {
        "first_name": "Тарас",
        "last_name": "Шевченко",
        "phone": "+380671234567",
        "birth_date": "1990-03-09",
        "city_id": city_id,
        "terms_consent": True,
        "personal_data_consent": True,
    }


@pytest.fixture
def signed_in_with_google(client: TestClient, google_returns) -> None:
    google_returns(GOOGLE_CLAIMS)
    client.get("/api/auth/google/callback?code=abc&state=xyz")


async def _add_other_user(session, city_id: int, nickname: str) -> None:
    session.add(
        User(
            google_sub="google-other",
            email="other@example.com",
            first_name="Леся",
            last_name="Українка",
            nickname=nickname,
            phone="+380501234567",
            birth_date=date(1991, 2, 25),
            city_id=city_id,
        )
    )


def register(client: TestClient, form: dict, **changes):
    return client.post("/api/auth/register", json={**form, **changes})


def error_fields(response) -> set[str]:
    return {error["loc"][-1] for error in response.json()["detail"]}


@pytest.mark.usefixtures("signed_in_with_google")
def test_registration_creates_user_and_session(
    client: TestClient, form: dict, city_id: int, db
) -> None:
    response = register(client, form, nickname="Taras_1814", bio="  Волонтерю з 2022  ")

    assert response.status_code == 201
    body = response.json()
    # Уся відповідь одним порівнянням: pytest покаже різницю за всіма полями одразу
    assert body == {
        "id": ANY,  # Перевіряється нижче: за ним знаходимо користувача в БД
        "email": "taras@example.com",
        "first_name": "Тарас",
        "last_name": "Шевченко",
        "patronymic": None,
        "nickname": "taras_1814",
        "phone": "+380671234567",
        "birth_date": "1990-03-09",
        "gender": "prefer_not_to_say",
        "city_id": city_id,
        "bio": "Волонтерю з 2022",
        "platform_role": "user",
        "parental_consent": False,
    }

    me = client.get("/api/auth/me").json()
    # У /auth/me до анкети додано рівень досвіду; без підтверджених годин він novice
    assert me == {
        "status": "authenticated",
        "user": {**body, "experience_level": "novice"},
        "organization": None,
    }

    user = db(lambda session: session.get(User, body["id"]))
    assert user.google_sub == GOOGLE_CLAIMS["sub"]
    assert user.profile_completed_at is not None
    assert user.parental_consent is False
    assert user.terms_consent_date == today_kyiv()
    assert user.personal_data_consent_date == today_kyiv()


@pytest.mark.usefixtures("signed_in_with_google")
def test_registration_counts_as_login(client: TestClient, form: dict, db) -> None:
    user_id = register(client, form).json()["id"]

    events = db(lambda session: session.execute(select(LoginEvent.user_id, LoginEvent.method)))
    assert events.all() == [(user_id, LoginMethodEnum.registration)]


@pytest.mark.usefixtures("signed_in_with_google")
@pytest.mark.parametrize("nickname", [None, "", "   "])
def test_nickname_is_generated_when_missing(client: TestClient, form: dict, nickname) -> None:
    response = register(client, form, nickname=nickname)

    assert response.status_code == 201
    assert response.json()["nickname"].startswith("volunteer_")


@pytest.mark.usefixtures("signed_in_with_google")
def test_nickname_must_be_unique_ignoring_case(
    client: TestClient, form: dict, city_id: int, db
) -> None:
    db(lambda session: _add_other_user(session, city_id, nickname="taras"))

    response = register(client, form, nickname="Taras")

    assert response.status_code == 409
    assert response.json()["detail"][0]["type"] == "nickname_taken"
    assert error_fields(response) == {"nickname"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_nickname_taken_between_check_and_insert(
    client: TestClient, form: dict, city_id: int, db, monkeypatch: pytest.MonkeyPatch
) -> None:
    db(lambda session: _add_other_user(session, city_id, nickname="taras"))

    async def not_taken(session, nickname: str) -> bool:
        return False

    monkeypatch.setattr(users_service, "is_nickname_taken", not_taken)

    response = register(client, form, nickname="taras")

    assert response.status_code == 409
    assert response.json()["detail"][0]["type"] == "nickname_taken"


@pytest.mark.usefixtures("signed_in_with_google")
@pytest.mark.parametrize(
    "phone", ["+380 67 123 45 67", "380671234567", "0671234567", "(067) 123-45-67"]
)
def test_phone_is_normalized(client: TestClient, form: dict, phone: str) -> None:
    response = register(client, form, phone=phone)

    assert response.status_code == 201
    assert response.json()["phone"] == "+380671234567"


@pytest.mark.usefixtures("signed_in_with_google")
@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("phone", "+48123456789"),
        ("phone", "067123456"),
        ("phone", "+3806712345678"),
        ("phone", "+380067123456"),
        ("phone", "0067123456"),
        ("first_name", "Тарас1"),
        ("first_name", "   "),
        ("last_name", "-Шевченко"),
        ("patronymic", "Григорович!"),
        ("nickname", "ta"),
        ("nickname", "тарас"),
        ("nickname", "taras shevchenko"),
        ("gender", "other"),
        ("birth_date", "2099-01-01"),
        ("birth_date", "1800-01-01"),
        ("bio", "x" * 2001),
        ("city_id", 0),
        # Більше за integer у БД: без перевірки була б помилка 500
        ("city_id", 2**31),
    ],
)
def test_invalid_field_is_rejected(client: TestClient, form: dict, field: str, value) -> None:
    response = register(client, form, **{field: value})

    assert response.status_code == 422
    assert error_fields(response) == {field}


@pytest.mark.usefixtures("signed_in_with_google")
@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("first_name", "Тарас1", "invalid_person_name"),
        ("last_name", "-Шевченко", "invalid_person_name"),
        ("last_name", "Квітка--Основ'яненко", "invalid_person_name"),
        ("patronymic", "Григорович!", "invalid_person_name"),
        ("nickname", "тарас", "invalid_nickname"),
        ("nickname", "taras shevchenko", "invalid_nickname"),
    ],
)
def test_format_error_has_own_code(
    client: TestClient, form: dict, field: str, value: str, code: str
) -> None:
    """Свій код, а не string_pattern_mismatch з регулярним виразом у ctx: за кодом фронтенд
    показує підказку, який формат потрібен."""
    response = register(client, form, **{field: value})

    assert response.status_code == 422
    assert error_type(response) == code
    [error] = response.json()["detail"]
    assert error["loc"] == ["body", field]
    assert "ctx" not in error


@pytest.mark.usefixtures("signed_in_with_google")
def test_names_with_apostrophes_and_hyphens(client: TestClient, form: dict) -> None:
    response = register(
        client, form, first_name="Мар’яна", last_name="Квітка-Основ'яненко", patronymic="Ілліч"
    )

    assert response.status_code == 201


def years_ago(years: int) -> date:
    today = today_kyiv()
    try:
        return today.replace(year=today.year - years)
    except ValueError:  # 29 лютого
        return today.replace(year=today.year - years, day=28)


@pytest.mark.usefixtures("signed_in_with_google")
def test_user_turning_14_tomorrow_is_rejected(client: TestClient, form: dict) -> None:
    response = register(client, form, birth_date=(years_ago(14) + timedelta(days=1)).isoformat())

    assert response.status_code == 422
    assert error_fields(response) == {"birth_date"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_user_under_14_is_rejected_even_with_parental_consent(
    client: TestClient, form: dict
) -> None:
    response = register(client, form, birth_date=years_ago(13).isoformat(), parental_consent=True)

    assert response.status_code == 422
    assert error_fields(response) == {"birth_date"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_minor_without_parental_consent_is_rejected(client: TestClient, form: dict) -> None:
    response = register(client, form, birth_date=years_ago(16).isoformat())

    assert response.status_code == 422
    assert error_fields(response) == {"parental_consent"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_minor_with_parental_consent_is_accepted(client: TestClient, form: dict, db) -> None:
    response = register(client, form, birth_date=years_ago(16).isoformat(), parental_consent=True)

    assert response.status_code == 201
    assert response.json()["parental_consent"] is True

    user = db(lambda session: session.get(User, response.json()["id"]))
    assert user.parental_consent is True
    assert user.terms_consent_date == today_kyiv()
    assert user.personal_data_consent_date == today_kyiv()


@pytest.mark.usefixtures("signed_in_with_google")
def test_user_turning_14_today_with_parental_consent_is_accepted(
    client: TestClient, form: dict
) -> None:
    response = register(client, form, birth_date=years_ago(14).isoformat(), parental_consent=True)

    assert response.status_code == 201
    assert response.json()["parental_consent"] is True


@pytest.mark.usefixtures("signed_in_with_google")
def test_user_turning_14_today_without_parental_consent_is_rejected(
    client: TestClient, form: dict
) -> None:
    response = register(client, form, birth_date=years_ago(14).isoformat(), parental_consent=False)

    assert response.status_code == 422
    assert error_fields(response) == {"parental_consent"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_user_turning_18_tomorrow_without_parental_consent_is_rejected(
    client: TestClient, form: dict
) -> None:
    response = register(client, form, birth_date=(years_ago(18) + timedelta(days=1)).isoformat())

    assert response.status_code == 422
    assert error_fields(response) == {"parental_consent"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_user_turning_18_tomorrow_with_parental_consent_is_accepted(
    client: TestClient, form: dict
) -> None:
    response = register(
        client,
        form,
        birth_date=(years_ago(18) + timedelta(days=1)).isoformat(),
        parental_consent=True,
    )

    assert response.status_code == 201
    assert response.json()["parental_consent"] is True


@pytest.mark.usefixtures("signed_in_with_google")
def test_user_turning_18_today_is_accepted(client: TestClient, form: dict) -> None:
    response = register(client, form, birth_date=years_ago(18).isoformat())

    assert response.status_code == 201
    assert response.json()["parental_consent"] is False


@pytest.mark.usefixtures("signed_in_with_google")
def test_terms_consent_rejected_when_false(client: TestClient, form: dict) -> None:
    response = register(client, form, terms_consent=False)

    assert response.status_code == 422
    assert error_fields(response) == {"terms_consent"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_personal_data_consent_rejected_when_false(client: TestClient, form: dict) -> None:
    response = register(client, form, personal_data_consent=False)

    assert response.status_code == 422
    assert error_fields(response) == {"personal_data_consent"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_registration_omitting_terms_consent_is_rejected(client: TestClient, form: dict) -> None:
    payload = {k: v for k, v in form.items() if k != "terms_consent"}
    response = client.post("/api/auth/register", json=payload)

    assert response.status_code == 422
    assert error_fields(response) == {"terms_consent"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_registration_omitting_personal_data_consent_is_rejected(
    client: TestClient, form: dict
) -> None:
    payload = {k: v for k, v in form.items() if k != "personal_data_consent"}
    response = client.post("/api/auth/register", json=payload)

    assert response.status_code == 422
    assert error_fields(response) == {"personal_data_consent"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_unknown_city_is_rejected(client: TestClient, form: dict) -> None:
    response = register(client, form, city_id=form["city_id"] + 1)

    assert response.status_code == 422
    assert error_fields(response) == {"city_id"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_user_cannot_set_privileged_fields(client: TestClient, form: dict) -> None:
    response = register(client, form, platform_role="admin")

    assert response.status_code == 422
    assert error_fields(response) == {"platform_role"}


@pytest.mark.usefixtures("signed_in_with_google")
def test_registration_cannot_be_repeated(client: TestClient, form: dict) -> None:
    registration_cookie = client.cookies.get("registration")
    assert register(client, form).status_code == 201

    client.cookies.set("registration", registration_cookie, path="/api")
    response = register(client, form, nickname="another_one")

    assert response.status_code == 409


def test_registration_requires_google_sign_in(client: TestClient, form: dict) -> None:
    assert register(client, form).status_code == 401


def test_cities_are_listed_by_name(client: TestClient, db) -> None:
    async def create(session) -> None:
        session.add_all(
            [City(name="Ятестове", region="Тестова"), City(name="Атестове", region="Тестова")]
        )

    db(create)

    response = client.get("/api/cities")

    assert response.status_code == 200
    names = [city["name"] for city in response.json()]
    # У БД є й справжні міста, тож перевіряємо лише порядок доданих
    assert [name for name in names if name.endswith("тестове")] == ["Атестове", "Ятестове"]
