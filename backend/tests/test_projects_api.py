from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app import auth
from app.models import (
    City,
    ExperienceLevelEnum,
    Organization,
    OrgMemberRoleEnum,
    OrgStatusEnum,
    Project,
    ProjectCategoryEnum,
    ProjectStatusEnum,
    User,
)
from tests.conftest import error_type, org_member

# Завжди в майбутньому: каталог показує лише проєкти, що ще не завершилися
STARTS_AT = datetime.now(UTC).replace(microsecond=0) + timedelta(days=30)


def project_payload(**changes) -> dict:
    """Мінімальне коректне тіло запиту на створення проєкту."""
    return {
        "title": "Еко-толока 2026",
        "description": "Прибирання території лісопарку",
        "starts_at": STARTS_AT.isoformat(),
        "ends_at": (STARTS_AT + timedelta(hours=3)).isoformat(),
        "is_online": True,
        "capacity": 10,
        "volunteer_hours": "1.0",
        "categories": ["ecology"],
    } | changes


def payload_without(field: str) -> dict:
    payload = project_payload()
    del payload[field]
    return payload


def sign_in(client: TestClient, user_id: int) -> None:
    token = auth._encode({"sub": str(user_id), "typ": "session"}, auth.SESSION_TTL)
    client.cookies.set("session", token, path="/api")


@pytest.fixture
def cities(db) -> tuple[int, int]:
    async def create(session) -> tuple[int, int]:
        c1 = City(name="Львів", region="Львівська")
        c2 = City(name="Київ", region="Київська")
        session.add_all([c1, c2])
        await session.flush()
        return c1.id, c2.id

    return db(create)


@pytest.fixture
def make_user(db, cities: tuple[int, int]):
    counter = iter(range(1, 1000))

    def make(first_name="Тарас", last_name="Шевченко", nickname=None) -> int:
        n = next(counter)
        nick = nickname or f"user_{n}"

        async def create(session) -> int:
            user = User(
                google_sub=f"google-{n}",
                email=f"user{n}@example.com",
                first_name=first_name,
                last_name=last_name,
                nickname=nick,
                phone="+380671234567",
                birth_date=date(1990, 3, 9),
                city_id=cities[0],
            )
            session.add(user)
            await session.flush()
            return user.id

        return db(create)

    return make


@pytest.fixture
def org_with_members(db, cities: tuple[int, int], make_user):
    c1, _ = cities
    owner_id = make_user(first_name="Олег", last_name="Власник", nickname="owner_1")
    admin_id = make_user(first_name="Анна", last_name="Адмін", nickname="admin_1")
    member_id = make_user(first_name="Марія", last_name="Учасник", nickname="member_1")

    async def create(session) -> tuple[int, int, int, int]:
        org = Organization(
            name="Благодійний фонд Надія",
            email="hope@example.com",
            phone="+380679998877",
            city_id=c1,
            description="Організація допомоги дітям",
            status=OrgStatusEnum.approved,
            created_by=owner_id,
        )
        org.members.append(org_member(org, owner_id, OrgMemberRoleEnum.owner))
        org.members.append(org_member(org, admin_id, OrgMemberRoleEnum.admin))
        org.members.append(org_member(org, member_id, OrgMemberRoleEnum.member))
        session.add(org)
        await session.flush()
        return org.id, owner_id, admin_id, member_id

    return db(create)


def _project(organization_id: int, **changes) -> Project:
    fields = {
        "organization_id": organization_id,
        "title": "Прибирання парку",
        "description": "Збираємо сміття в парку",
        "starts_at": STARTS_AT,
        "ends_at": STARTS_AT + timedelta(hours=3),
        "is_online": True,
        "capacity": 10,
        "volunteer_hours": Decimal("2.5"),
        "status": ProjectStatusEnum.published,
    } | changes
    if fields["status"] != ProjectStatusEnum.draft:
        fields.setdefault("published_at", datetime.now(UTC))
    return Project(**fields)


# =====================================================================
# Tests: POST /api/projects (Permissions and Creation)
# =====================================================================


def test_create_project_unauthenticated_401(client: TestClient) -> None:
    response = client.post(
        "/api/projects",
        json=project_payload(),
    )
    assert response.status_code == 401
    assert error_type(response) == "not_authenticated"


def test_create_project_volunteer_without_org_403(client: TestClient, make_user) -> None:
    volunteer_id = make_user()
    sign_in(client, volunteer_id)

    response = client.post(
        "/api/projects",
        json=project_payload(),
    )
    assert response.status_code == 403
    assert error_type(response) == "no_organization"


def test_create_project_regular_member_cannot_create_403(
    client: TestClient, org_with_members: tuple[int, int, int, int]
) -> None:
    _, _, _, member_id = org_with_members
    sign_in(client, member_id)

    response = client.post(
        "/api/projects",
        json=project_payload(),
    )
    assert response.status_code == 403
    assert error_type(response) == "not_project_manager"


def test_create_project_blocked_organization_403(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, owner_id, _, _ = org_with_members

    async def block(session) -> None:
        org = await session.get(Organization, org_id)
        org.status = OrgStatusEnum.blocked

    db(block)
    sign_in(client, owner_id)

    response = client.post(
        "/api/projects",
        json=project_payload(),
    )
    assert response.status_code == 403
    assert error_type(response) == "organization_blocked"


def test_create_project_rejected_organization_403(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, owner_id, _, _ = org_with_members

    async def reject(session) -> None:
        org = await session.get(Organization, org_id)
        org.status = OrgStatusEnum.rejected

    db(reject)
    sign_in(client, owner_id)

    response = client.post(
        "/api/projects",
        json=project_payload(),
    )
    assert response.status_code == 403
    assert error_type(response) == "organization_not_approved"


def test_create_project_pending_organization_403(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    # Ще не схвалена адміністратором платформи організація не публікує проєктів (R-12)
    org_id, owner_id, _, _ = org_with_members

    async def make_pending(session) -> None:
        org = await session.get(Organization, org_id)
        org.status = OrgStatusEnum.pending

    db(make_pending)
    sign_in(client, owner_id)

    response = client.post("/api/projects", json=project_payload())
    assert response.status_code == 403
    assert error_type(response) == "organization_not_approved"


def _add_organization(db, owner_id: int, city_id: int, status: OrgStatusEnum) -> int:
    async def create(session) -> int:
        org = Organization(
            name="Другий фонд",
            email="second@example.com",
            phone="+380679998877",
            city_id=city_id,
            status=status,
            created_by=owner_id,
        )
        org.members.append(org_member(org, owner_id, OrgMemberRoleEnum.owner))
        session.add(org)
        await session.flush()
        return org.id

    return db(create)


def test_create_project_for_chosen_organization_201(
    client: TestClient, db, cities: tuple[int, int], org_with_members
) -> None:
    org_id, owner_id, _, _ = org_with_members
    second_org_id = _add_organization(db, owner_id, cities[0], OrgStatusEnum.approved)
    sign_in(client, owner_id)

    chosen = client.post("/api/projects", json=project_payload(organization_id=second_org_id))
    default = client.post("/api/projects", json=project_payload())

    assert chosen.status_code == 201
    assert chosen.json()["organization_id"] == second_org_id
    # Без organization_id проєкт створюється в найдавнішій організації користувача
    assert default.status_code == 201
    assert default.json()["organization_id"] == org_id


def test_create_project_checks_status_of_chosen_organization_403(
    client: TestClient, db, cities: tuple[int, int], org_with_members
) -> None:
    # Схвалена перша організація не дає права публікувати від імені несхваленої другої
    _, owner_id, _, _ = org_with_members
    pending_org_id = _add_organization(db, owner_id, cities[0], OrgStatusEnum.pending)
    sign_in(client, owner_id)

    response = client.post("/api/projects", json=project_payload(organization_id=pending_org_id))

    assert response.status_code == 403
    assert error_type(response) == "organization_not_approved"


def test_create_project_for_foreign_organization_403(
    client: TestClient, db, cities: tuple[int, int], make_user, org_with_members
) -> None:
    # Власник іншої схваленої організації не може створити проєкт у чужій
    org_id, _, _, _ = org_with_members
    stranger_id = make_user()
    _add_organization(db, stranger_id, cities[0], OrgStatusEnum.approved)
    sign_in(client, stranger_id)

    response = client.post("/api/projects", json=project_payload(organization_id=org_id))

    assert response.status_code == 403
    assert error_type(response) == "not_organization_member"


def test_create_project_authorized_owner_201_required_fields_only(
    client: TestClient, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, owner_id, _, _ = org_with_members
    sign_in(client, owner_id)

    response = client.post("/api/projects", json=project_payload())
    assert response.status_code == 201
    data = response.json()
    assert isinstance(data["id"], int)
    assert data["organization_id"] == org_id
    assert data["title"] == "Еко-толока 2026"
    assert data["description"] == "Прибирання території лісопарку"
    assert data["status"] == "published"
    assert data["is_online"] is True
    assert data["capacity"] == 10
    assert float(data["volunteer_hours"]) == 1.0
    assert data["categories"] == ["ecology"]
    assert data["tags"] == []
    assert data["starts_at"] is not None
    assert data["ends_at"] is not None
    assert data["created_at"] is not None
    assert data["updated_at"] is not None


def test_create_project_authorized_admin_201_full_payload(
    client: TestClient, cities: tuple[int, int], org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, admin_id, _ = org_with_members
    c1, _ = cities
    sign_in(client, admin_id)

    starts = (datetime.now(UTC) + timedelta(days=2)).isoformat()
    ends = (datetime.now(UTC) + timedelta(days=2, hours=4)).isoformat()
    payload = {
        "title": "Майстер-клас для дітей",
        "description": "Навчання програмуванню та робототехніці",
        "starts_at": starts,
        "ends_at": ends,
        "is_online": False,
        "city_id": c1,
        "address": "вул. Франка, 10",
        "capacity": 30,
        "volunteer_hours": "3.5",
        "is_adult_only": False,
        "experience_level": "amateur",
        "categories": ["education", "children"],
        "tags": ["освіта", "робототехніка"],
    }
    response = client.post("/api/projects", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert data["organization_id"] == org_id
    assert data["title"] == payload["title"]
    assert data["description"] == payload["description"]
    assert data["is_online"] is False
    assert data["city_id"] == c1
    assert data["address"] == "вул. Франка, 10"
    assert data["capacity"] == 30
    assert float(data["volunteer_hours"]) == 3.5
    assert data["experience_level"] == "amateur"
    assert data["categories"] == ["education", "children"]
    assert data["tags"] == ["освіта", "робототехніка"]
    assert data["status"] == "published"


def test_create_project_normalizes_tags_and_categories(
    client: TestClient, org_with_members: tuple[int, int, int, int]
) -> None:
    _, owner_id, _, _ = org_with_members
    sign_in(client, owner_id)

    payload = project_payload(
        categories=["idp", "education", "idp"],
        tags=["#Толока", " толока ", "Пам'ять", "пам’ять", "Великий  день", "#НМТ-2026"],
    )
    response = client.post("/api/projects", json=payload)
    assert response.status_code == 201
    data = response.json()
    # Дублікати відкидаються, порядок першої появи зберігається
    assert data["categories"] == ["idp", "education"]
    assert data["tags"] == ["толока", "памʼять", "великий_день", "нмт-2026"]


def test_create_project_nonexistent_city_422(
    client: TestClient, org_with_members: tuple[int, int, int, int]
) -> None:
    _, owner_id, _, _ = org_with_members
    sign_in(client, owner_id)

    response = client.post(
        "/api/projects",
        json=project_payload(is_online=False, city_id=99999999, address="вул. Шевченка, 1"),
    )
    assert response.status_code == 422
    errs = response.json()["detail"]
    assert any(e["type"] == "city_not_found" and "city_id" in e["loc"] for e in errs)


@pytest.mark.parametrize(
    "payload",
    [
        project_payload(title="a"),
        project_payload(title="   "),
        project_payload(description=""),
        project_payload(capacity=0),
        project_payload(capacity=-5),
        project_payload(volunteer_hours=0),
        project_payload(
            starts_at=STARTS_AT.isoformat(),
            ends_at=(STARTS_AT - timedelta(hours=2)).isoformat(),
        ),
        project_payload(extra_bad_field=123),
        # Обов'язкові поля (R-12, R-22) не мають значень за замовчуванням
        payload_without("starts_at"),
        payload_without("ends_at"),
        payload_without("capacity"),
        payload_without("volunteer_hours"),
        # Офлайн-подія без міста чи адреси не перетворюється мовчки на онлайн
        project_payload(is_online=False),
        project_payload(is_online=False, address="вул. Франка, 10"),
        # Сфера обов'язкова, зі сталого набору, не більше двох
        payload_without("categories"),
        project_payload(categories=[]),
        project_payload(categories=["space"]),
        project_payload(categories=["ecology", "idp", "animals"]),
        # Створити можна лише чернетку чи опублікований проєкт: завершує й скасовує сервер
        project_payload(status="completed"),
        project_payload(status="cancelled"),
        project_payload(status="unknown"),
        # Хештеги: не порожні, без спецсимволів, до 30 символів, не більше п'яти
        project_payload(tags=[""]),
        project_payload(tags=["#"]),
        project_payload(tags=["тег!"]),
        project_payload(tags=["a/b"]),
        project_payload(tags=["_тег"]),
        project_payload(tags=["т" * 31]),
        project_payload(tags=[f"тег{i}" for i in range(6)]),
    ],
)
def test_create_project_validation_errors(
    client: TestClient, org_with_members: tuple[int, int, int, int], payload: dict
) -> None:
    _, owner_id, _, _ = org_with_members
    sign_in(client, owner_id)

    response = client.post("/api/projects", json=payload)
    assert response.status_code == 422


# =====================================================================
# Tests: GET /api/projects (Catalog Browsing and Filtering)
# =====================================================================


def test_list_projects_returns_only_published(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members

    async def seed(session) -> None:
        p_pub = _project(org_id, title="Опублікований проєкт", status=ProjectStatusEnum.published)
        p_draft = _project(org_id, title="Чернетка", status=ProjectStatusEnum.draft)
        p_comp = _project(org_id, title="Завершений проєкт", status=ProjectStatusEnum.completed)
        p_canc = _project(org_id, title="Скасований проєкт", status=ProjectStatusEnum.cancelled)
        session.add_all([p_pub, p_draft, p_comp, p_canc])

    db(seed)

    response = client.get("/api/projects")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["title"] == "Опублікований проєкт"
    assert data["items"][0]["status"] == "published"
    assert data["items"][0]["organization"] == {"id": org_id, "name": "Благодійний фонд Надія"}


def test_list_projects_excludes_ended(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members
    now = datetime.now(UTC)

    async def seed(session) -> None:
        session.add_all(
            [
                _project(org_id, title="Майбутній проєкт"),
                _project(
                    org_id,
                    title="Триває зараз",
                    starts_at=now - timedelta(hours=1),
                    ends_at=now + timedelta(hours=1),
                ),
                _project(
                    org_id,
                    title="Вже завершився",
                    starts_at=now - timedelta(days=2),
                    ends_at=now - timedelta(days=1),
                ),
            ]
        )

    db(seed)

    titles = {project["title"] for project in client.get("/api/projects").json()["items"]}
    assert titles == {"Майбутній проєкт", "Триває зараз"}


def test_list_projects_pagination(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members

    async def seed(session) -> None:
        for i in range(5):
            session.add(_project(org_id, title=f"Проєкт {i}", status=ProjectStatusEnum.published))

    db(seed)

    res_all = client.get("/api/projects?limit=10").json()["items"]
    assert len(res_all) == 5
    # total — уся кількість під фільтром, незалежно від limit і offset
    assert client.get("/api/projects?limit=2&offset=4").json()["total"] == 5

    res_lim = client.get("/api/projects?limit=2").json()["items"]
    assert len(res_lim) == 2
    assert res_lim[0]["id"] == res_all[0]["id"]
    assert res_lim[1]["id"] == res_all[1]["id"]

    res_off = client.get("/api/projects?limit=2&offset=2").json()["items"]
    assert len(res_off) == 2
    assert res_off[0]["id"] == res_all[2]["id"]

    res_empty = client.get("/api/projects?limit=2&offset=10").json()["items"]
    assert res_empty == []


@pytest.mark.parametrize(
    ("limit", "offset", "expected_code"),
    [
        (0, 0, 422),
        (101, 0, 422),
        (-1, 0, 422),
        (10, -1, 422),
    ],
)
def test_list_projects_pagination_validation(
    client: TestClient, limit: int, offset: int, expected_code: int
) -> None:
    response = client.get(f"/api/projects?limit={limit}&offset={offset}")
    assert response.status_code == expected_code


def test_list_projects_search_filter(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members

    async def seed(session) -> None:
        p1 = _project(
            org_id,
            title="Екологічна толока в парку",
            description="Збір пластику та сміття",
            status=ProjectStatusEnum.published,
        )
        p2 = _project(
            org_id,
            title="Допомога сиротинцям",
            description="Збір теплих речей для дітей",
            status=ProjectStatusEnum.published,
        )
        p3 = _project(
            org_id,
            title="Кулінарний воркшоп",
            description="Готуємо обіди для літніх людей",
            status=ProjectStatusEnum.published,
        )
        p4 = _project(
            org_id,
            title="Чернетка толока",
            description="Неактивний проєкт",
            status=ProjectStatusEnum.draft,
        )
        session.add_all([p1, p2, p3, p4])

    db(seed)

    # 1. Пошук у заголовку
    res1 = client.get("/api/projects?search=толока").json()["items"]
    assert len(res1) == 1
    assert res1[0]["title"] == "Екологічна толока в парку"

    # 2. Нечутливість до регістру
    res2 = client.get("/api/projects?search=ТОЛОКА").json()["items"]
    assert len(res2) == 1
    assert res2[0]["title"] == "Екологічна толока в парку"

    # 3. Пошук в описі (пластику)
    res3 = client.get("/api/projects?search=пластику").json()["items"]
    assert len(res3) == 1
    assert res3[0]["title"] == "Екологічна толока в парку"

    # 4. Пошук в описі (дітей)
    res4 = client.get("/api/projects?search=дітей").json()["items"]
    assert len(res4) == 1
    assert res4[0]["title"] == "Допомога сиротинцям"

    # 5. Пошук без збігів
    res5 = client.get("/api/projects?search=неіснуюче").json()["items"]
    assert res5 == []


def test_list_projects_search_escapes_special_characters(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members

    async def seed(session) -> None:
        p1 = _project(
            org_id,
            title="Проєкт 100% готовності",
            description="Успішний результат",
            status=ProjectStatusEnum.published,
        )
        p2 = _project(
            org_id,
            title="Проєкт 1000 завдань",
            description="Багато роботи",
            status=ProjectStatusEnum.published,
        )
        session.add_all([p1, p2])

    db(seed)

    res = client.get("/api/projects?search=100%").json()["items"]
    assert len(res) == 1
    assert res[0]["title"] == "Проєкт 100% готовності"


def test_list_projects_filter_by_city(
    client: TestClient, db, cities: tuple[int, int], org_with_members: tuple[int, int, int, int]
) -> None:
    c1, c2 = cities
    org_id, _, _, _ = org_with_members

    async def seed(session) -> None:
        p1 = _project(
            org_id,
            title="Проєкт у Львові",
            city_id=c1,
            address="вул. Шевченка, 1",
            is_online=False,
            status=ProjectStatusEnum.published,
        )
        p2 = _project(
            org_id,
            title="Проєкт у Києві",
            city_id=c2,
            address="вул. Хрещатик, 1",
            is_online=False,
            status=ProjectStatusEnum.published,
        )
        p3 = _project(
            org_id,
            title="Онлайн проєкт",
            city_id=None,
            address=None,
            is_online=True,
            status=ProjectStatusEnum.published,
        )
        session.add_all([p1, p2, p3])

    db(seed)

    res_c1 = client.get(f"/api/projects?city_id={c1}").json()["items"]
    assert len(res_c1) == 1
    assert res_c1[0]["title"] == "Проєкт у Львові"

    res_c2 = client.get(f"/api/projects?city_id={c2}").json()["items"]
    assert len(res_c2) == 1
    assert res_c2[0]["title"] == "Проєкт у Києві"

    res_empty = client.get("/api/projects?city_id=999999").json()["items"]
    assert res_empty == []


def test_list_projects_filter_by_tags(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members

    async def seed(session) -> None:
        session.add_all(
            [
                _project(org_id, title="Екологія", tags=["екологія"]),
                _project(org_id, title="Діти", tags=["діти", "освіта"]),
                _project(org_id, title="Тварини", tags=["тварини"]),
                _project(org_id, title="Без тегів", tags=[]),
                _project(
                    org_id,
                    title="Чернетка з тегом",
                    tags=["екологія"],
                    status=ProjectStatusEnum.draft,
                ),
            ]
        )

    db(seed)

    def titles(query: str) -> set[str]:
        res = client.get(f"/api/projects?{query}")
        assert res.status_code == 200
        return {project["title"] for project in res.json()["items"]}

    assert titles("tags=екологія") == {"Екологія"}
    # Кілька тегів: будь-який із них
    assert titles("tags=екологія&tags=освіта") == {"Екологія", "Діти"}
    assert titles("tags=невідомий") == set()
    # Порожні й пробільні значення не фільтрують
    assert titles("tags=&tags=%20") == {"Екологія", "Діти", "Тварини", "Без тегів"}
    assert titles("tags=%20діти%20") == {"Діти"}
    # Фільтр нормалізує хештег так само, як збереження
    assert titles("tags=%23Екологія") == {"Екологія"}


def test_list_projects_filter_by_tags_and_city(
    client: TestClient, db, cities: tuple[int, int], org_with_members: tuple[int, int, int, int]
) -> None:
    c1, c2 = cities
    org_id, _, _, _ = org_with_members

    async def seed(session) -> None:
        offline = {"is_online": False, "address": "вул. Шевченка, 1"}
        session.add_all(
            [
                _project(org_id, title="Львів", tags=["діти"], city_id=c1, **offline),
                _project(org_id, title="Київ", tags=["діти"], city_id=c2, **offline),
            ]
        )

    db(seed)

    res = client.get(f"/api/projects?tags=діти&city_id={c1}").json()["items"]
    assert [project["title"] for project in res] == ["Львів"]


def test_list_projects_too_many_tags_422(client: TestClient) -> None:
    query = "&".join(f"tags=t{i}" for i in range(21))
    assert client.get(f"/api/projects?{query}").status_code == 422


def test_list_projects_too_long_tag_422(client: TestClient) -> None:
    assert client.get(f"/api/projects?tags={'т' * 101}").status_code == 422


def test_list_projects_filter_by_categories(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members

    async def seed(session) -> None:
        session.add_all(
            [
                _project(org_id, title="Толока", categories=["ecology"], tags=["толока"]),
                _project(org_id, title="Уроки", categories=["education", "idp"]),
                _project(org_id, title="Притулок", categories=["animals"], tags=["толока"]),
                _project(
                    org_id,
                    title="Чернетка",
                    categories=["ecology"],
                    status=ProjectStatusEnum.draft,
                ),
            ]
        )

    db(seed)

    def titles(query: str) -> set[str]:
        res = client.get(f"/api/projects?{query}")
        assert res.status_code == 200
        return {project["title"] for project in res.json()["items"]}

    assert titles("categories=ecology") == {"Толока"}
    assert titles("categories=idp") == {"Уроки"}
    # Кілька сфер: будь-яка з них
    assert titles("categories=ecology&categories=idp") == {"Толока", "Уроки"}
    assert titles("categories=elderly") == set()
    # Сфера й хештег разом: обидві умови
    assert titles("categories=animals&tags=толока") == {"Притулок"}
    # Повтор сфери не змінює результат
    assert titles("categories=ecology&categories=ecology") == {"Толока"}

    item = client.get("/api/projects?categories=idp").json()["items"][0]
    assert item["categories"] == ["education", "idp"]


@pytest.mark.parametrize(
    "query",
    [
        "categories=space",
        "categories=",
        "categories=Ecology",
        # Більше значень, ніж сфер загалом
        "&".join(["categories=ecology"] * (len(ProjectCategoryEnum) + 1)),
    ],
)
def test_list_projects_invalid_categories_422(client: TestClient, query: str) -> None:
    assert client.get(f"/api/projects?{query}").status_code == 422


def test_list_categories(client: TestClient) -> None:
    response = client.get("/api/categories")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=3600"
    data = response.json()
    assert [item["key"] for item in data] == [category.value for category in ProjectCategoryEnum]
    assert data[0] == {"key": "ecology", "name": "Екологія"}
    assert data[-1] == {"key": "other", "name": "Інше"}
    assert all(item["name"] for item in data)


def test_list_projects_invalid_city_id(client: TestClient) -> None:
    assert client.get("/api/projects?city_id=0").status_code == 422
    assert client.get("/api/projects?city_id=-1").status_code == 422


# =====================================================================
# Tests: GET /api/projects/{id} (Project Details)
# =====================================================================


def test_get_project_details_200_published(
    client: TestClient, db, cities: tuple[int, int], org_with_members: tuple[int, int, int, int]
) -> None:
    c1, _ = cities
    org_id, _, _, _ = org_with_members

    async def seed(session) -> int:
        p = _project(
            org_id,
            title="Детальний опублікований проєкт",
            description="Повний опис для перевірки деталей",
            city_id=c1,
            address="вул. Свободи, 1",
            is_online=False,
            capacity=50,
            volunteer_hours=Decimal("5.0"),
            is_adult_only=True,
            experience_level=ExperienceLevelEnum.pro,
            tags=["допомога", "ветерани"],
            status=ProjectStatusEnum.published,
        )
        session.add(p)
        await session.flush()
        return p.id

    proj_id = db(seed)

    response = client.get(f"/api/projects/{proj_id}")
    assert response.status_code == 200
    data = response.json()
    assert data["id"] == proj_id
    assert data["organization_id"] == org_id
    assert data["title"] == "Детальний опублікований проєкт"
    assert data["description"] == "Повний опис для перевірки деталей"
    assert data["status"] == "published"
    assert data["city_id"] == c1
    # Гість не бачить точних адреси й часу (R-22), лише дні події
    assert data["address"] is None
    assert data["starts_at"] is None
    assert data["starts_on"] is not None
    assert data["details_hidden"] is True
    assert data["is_online"] is False
    assert data["capacity"] == 50
    assert float(data["volunteer_hours"]) == 5.0
    assert data["is_adult_only"] is True
    assert data["experience_level"] == "pro"
    assert data["tags"] == ["допомога", "ветерани"]
    assert data["created_at"] is not None
    assert data["updated_at"] is not None


def test_get_project_details_404_for_draft(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members

    async def seed(session) -> int:
        p = _project(org_id, status=ProjectStatusEnum.draft)
        session.add(p)
        await session.flush()
        return p.id

    draft_id = db(seed)
    response = client.get(f"/api/projects/{draft_id}")
    assert response.status_code == 404
    assert error_type(response) == "project_not_found"


def test_get_project_details_public_for_completed(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    """Завершений проєкт публічний (задача 512), але точні час і місце — як і раніше (R-22)."""
    org_id, _, _, _ = org_with_members

    async def seed(session) -> int:
        p = _project(org_id, status=ProjectStatusEnum.completed)
        session.add(p)
        await session.flush()
        return p.id

    completed_id = db(seed)
    response = client.get(f"/api/projects/{completed_id}")
    assert response.status_code == 200
    assert response.json()["status"] == "completed"
    assert response.json()["details_hidden"] is True


def test_get_project_details_404_for_cancelled(
    client: TestClient, db, org_with_members: tuple[int, int, int, int]
) -> None:
    org_id, _, _, _ = org_with_members

    async def seed(session) -> int:
        p = _project(org_id, status=ProjectStatusEnum.cancelled)
        session.add(p)
        await session.flush()
        return p.id

    cancelled_id = db(seed)
    response = client.get(f"/api/projects/{cancelled_id}")
    assert response.status_code == 404
    assert error_type(response) == "project_not_found"


@pytest.mark.parametrize("project_id", ["0", "-1", str(2**63), "abc"])
def test_get_project_details_invalid_id_422(client: TestClient, project_id: str) -> None:
    # Без межі id понад bigint падав би з 500 у БД
    assert client.get(f"/api/projects/{project_id}").status_code == 422


@pytest.mark.parametrize("value", [0, 2**63])
def test_create_project_invalid_organization_id_422(
    client: TestClient, org_with_members, value: int
) -> None:
    _, owner_id, _, _ = org_with_members
    sign_in(client, owner_id)

    response = client.post("/api/projects", json=project_payload(organization_id=value))

    assert response.status_code == 422


def test_create_project_bigint_organization_id_403(client: TestClient, org_with_members) -> None:
    # id організацій — bigint: id понад межу integer валідний, але організація не своя
    _, owner_id, _, _ = org_with_members
    sign_in(client, owner_id)

    response = client.post("/api/projects", json=project_payload(organization_id=2**31))

    assert response.status_code == 403


def test_get_project_details_404_for_nonexistent(client: TestClient) -> None:
    response = client.get("/api/projects/99999999")
    assert response.status_code == 404
    assert error_type(response) == "project_not_found"


@pytest.mark.parametrize(
    "query",
    ["/api/projects?search=a%00b", "/api/projects?tags=%00", "/api/projects/tags?q=%00"],
)
def test_nul_in_search_is_422(client: TestClient, query: str) -> None:
    """Postgres не приймає NUL у тексті: без перевірки запит падав би з 500."""
    response = client.get(query)

    assert response.status_code == 422
    assert error_type(response) == "nul_character"
