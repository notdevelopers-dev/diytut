import os

# Налаштування для тестів; змінні з оточення контейнера мають пріоритет
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost:5432/test")
os.environ.setdefault("GOOGLE_CLIENT_ID", "test-client-id")
os.environ.setdefault("GOOGLE_CLIENT_SECRET", "test-client-secret")
os.environ.setdefault("GOOGLE_REDIRECT_URI", "http://testserver/api/auth/google/callback")
os.environ.setdefault("SECRET_KEY", "test-secret-key-at-least-32-bytes-long")
os.environ.setdefault("COOKIE_SECURE", "false")

from collections.abc import AsyncIterator, Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

from app import auth
from app.config import settings
from app.db import engine, get_db_session
from app.main import app
from app.models import Organization, OrganizationMember, OrgMemberRoleEnum
from app.services import stats as stats_service
from app.services.organizations import add_default_roles, get_system_role

GOOGLE_CLAIMS = {
    "sub": "google-123",
    "email": "Taras@Example.com",
    "email_verified": True,
    "given_name": "Тарас",
    "family_name": "Шевченко",
}


@pytest.fixture(autouse=True)
def _fresh_public_stats() -> None:
    """Кеш публічної статистики живе в пам'яті процесу, спільного для всіх тестів."""
    stats_service.clear_public_stats_cache()


@pytest.fixture(scope="session")
def _shared_client() -> Iterator[TestClient]:
    # Один клієнт, а отже й один event loop, на всі тести: пул з'єднань БД прив'язаний до loop
    with TestClient(app, follow_redirects=False) as client:
        yield client


@pytest.fixture
def db_session(_shared_client: TestClient) -> Iterator[AsyncSession]:
    """Сесія всередині транзакції, яку після тесту відкочуємо: у БД нічого не лишається.

    commit і rollback у коді застосунку працюють із точками збереження всередині неї.
    """
    portal = _shared_client.portal

    async def begin() -> tuple[AsyncConnection, AsyncSession]:
        connection = await engine.connect()
        await connection.begin()
        session = AsyncSession(
            bind=connection, expire_on_commit=False, join_transaction_mode="create_savepoint"
        )
        return connection, session

    async def rollback(connection: AsyncConnection, session: AsyncSession) -> None:
        await session.close()
        await connection.rollback()
        await connection.close()

    connection, session = portal.call(begin)
    yield session
    portal.call(rollback, connection, session)


@pytest.fixture
def client(_shared_client: TestClient, db_session: AsyncSession) -> Iterator[TestClient]:
    async def get_test_session() -> AsyncIterator[AsyncSession]:
        yield db_session

    app.dependency_overrides[get_db_session] = get_test_session
    yield _shared_client
    app.dependency_overrides.clear()
    _shared_client.cookies.clear()


@pytest.fixture
def db(client: TestClient, db_session: AsyncSession) -> Callable[..., Any]:
    """Виконує async-функцію з сесією БД тесту в тому ж event loop, що й застосунок."""

    def run(fn: Callable[..., Any]) -> Any:
        async def wrapper() -> Any:
            result = await fn(db_session)
            await db_session.commit()
            return result

        return client.portal.call(wrapper)

    return run


@pytest.fixture
def media_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Тимчасова тека для завантажених файлів замість volume (MEDIA_ROOT)."""
    monkeypatch.setattr(settings, "media_root", tmp_path)
    return tmp_path


@pytest.fixture
def google_returns(monkeypatch: pytest.MonkeyPatch) -> Callable[[dict], None]:
    """Підміняє обмін коду на токен у Google заданими claims з ID-токена."""

    def _set(claims: dict) -> None:
        async def fake_authorize_access_token(request):
            return {"userinfo": claims}

        monkeypatch.setattr(
            auth.oauth.google, "authorize_access_token", fake_authorize_access_token
        )

    return _set


def error_type(response: Any) -> str:
    """Код єдиної помилки відповіді: `detail: [{type, loc, msg}]` (app.errors.ErrorCode)."""
    [error] = response.json()["detail"]
    return error["type"]


def org_member(
    organization: Organization, user_id: int, key: OrgMemberRoleEnum = OrgMemberRoleEnum.member
) -> OrganizationMember:
    """Учасник нової, ще не збереженої організації з її вбудованою роллю key.

    За першого виклику для організації створює її вбудовані ролі, як POST /api/organizations.
    """
    roles = {role.system_key: role for role in organization.roles} or add_default_roles(
        organization
    )
    return OrganizationMember(user_id=user_id, role=roles[key])


async def add_org_member(
    session: AsyncSession, organization_id: int, user_id: int, key: OrgMemberRoleEnum
) -> None:
    """Додає учасника вже збереженої організації з її вбудованою роллю key."""
    role = await get_system_role(session, organization_id, key)
    session.add(
        OrganizationMember(organization_id=organization_id, user_id=user_id, role_id=role.id)
    )
