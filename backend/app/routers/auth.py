from typing import Annotated
from urllib.parse import urlencode, urlsplit

from authlib.integrations.starlette_client import OAuthError
from fastapi import APIRouter, Cookie, Query, Request, Response, status
from fastapi.responses import RedirectResponse

from app import errors
from app.auth import (
    REGISTRATION_COOKIE,
    SESSION_COOKIE,
    GoogleIdentity,
    client_ip,
    end_session,
    oauth,
    read_registration_identity,
    start_registration,
    start_session,
)
from app.config import settings
from app.db import DbSessionDep
from app.models import LoginMethodEnum
from app.schemas.auth import Authenticated, RegistrationRequired
from app.schemas.users import RegistrationRequest, UserRead
from app.services.auth import get_auth_status
from app.services.logins import record_login
from app.services.users import get_user_id_by_google_sub, register_user

# Сторінки фронтенду, куди повертаємо користувача після входу
AFTER_LOGIN_URL = "/"
REGISTRATION_URL = "/register/complete"
LOGIN_FAILED_URL = "/login?error=google"
DEV_LOGIN_URL = "/api/auth/dev/login"
# Ключ у cookie oauth_state: сторінка, з якої користувача відправили на вхід
NEXT_SESSION_KEY = "next"
MAX_NEXT_LENGTH = 2000
# Куди не повертаємо після входу: API та самі сторінки входу й реєстрації
NEXT_FORBIDDEN_PREFIXES = ("/api", "/login", "/register")

router = APIRouter()


def safe_next_path(value: str | None) -> str | None:
    """Відносний шлях фронтенду для повернення після входу або None.

    Приймаємо лише шлях цього ж сайту: «//host» і «/\\host» браузер прочитав би як інший
    домен, тож їх, як і керівні символи, відкидаємо.
    """
    if not value or len(value) > MAX_NEXT_LENGTH:
        return None
    if not value.startswith("/") or value.startswith("//") or "\\" in value:
        return None
    if any(ord(char) < 0x20 or ord(char) == 0x7F for char in value):
        return None
    path = urlsplit(value).path
    if any(path == prefix or path.startswith(prefix + "/") for prefix in NEXT_FORBIDDEN_PREFIXES):
        return None
    return value


@router.get("/google/login")
async def google_login(
    request: Request, next_path: Annotated[str | None, Query(alias="next")] = None
) -> RedirectResponse:
    next_path = safe_next_path(next_path)
    if settings.dev_login:
        # Локальна розробка без ключів Google: замість Google — сторінка dev-входу
        url = DEV_LOGIN_URL + (f"?{urlencode({'next': next_path})}" if next_path else "")
        return RedirectResponse(url, status.HTTP_302_FOUND)
    # Переживає перехід до Google і назад у тій самій підписаній cookie, що й state OAuth
    if next_path:
        request.session[NEXT_SESSION_KEY] = next_path
    else:
        request.session.pop(NEXT_SESSION_KEY, None)
    return await oauth.google.authorize_redirect(request, settings.google_redirect_uri)


@router.get("/google/callback")
async def google_callback(request: Request, db_session: DbSessionDep) -> RedirectResponse:
    next_path = safe_next_path(request.session.pop(NEXT_SESSION_KEY, None))
    try:
        token = await oauth.google.authorize_access_token(request)
    except OAuthError:
        return RedirectResponse(LOGIN_FAILED_URL, status.HTTP_302_FOUND)

    claims = token.get("userinfo")
    if not claims or not claims.get("email_verified"):
        return RedirectResponse(LOGIN_FAILED_URL, status.HTTP_302_FOUND)
    identity = GoogleIdentity.from_claims(claims)

    user_id = await get_user_id_by_google_sub(db_session, identity.sub)
    if user_id is None:
        # Новий користувач: у БД нічого не пишемо, доки він не заповнить форму реєстрації
        response = RedirectResponse(REGISTRATION_URL, status.HTTP_302_FOUND)
        start_registration(response, identity)
    else:
        await record_login(db_session, user_id, LoginMethodEnum.google, client_ip(request))
        response = RedirectResponse(next_path or AFTER_LOGIN_URL, status.HTTP_302_FOUND)
        start_session(response, user_id)
    return response


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    data: RegistrationRequest,
    request: Request,
    db_session: DbSessionDep,
    response: Response,
    registration_token: Annotated[str | None, Cookie(alias=REGISTRATION_COOKIE)] = None,
) -> UserRead:
    identity = read_registration_identity(registration_token)
    if identity is None:
        raise errors.registration_expired()

    user = await register_user(db_session, identity, data)
    await record_login(db_session, user.id, LoginMethodEnum.registration, client_ip(request))
    start_session(response, user.id)
    return UserRead.model_validate(user)


@router.get("/me")
async def me(
    db_session: DbSessionDep,
    session_token: Annotated[str | None, Cookie(alias=SESSION_COOKIE)] = None,
    registration_token: Annotated[str | None, Cookie(alias=REGISTRATION_COOKIE)] = None,
) -> Authenticated | RegistrationRequired:
    return await get_auth_status(db_session, session_token, registration_token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(response: Response) -> None:
    end_session(response)
