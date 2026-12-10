"""Чернетки заявок на створення організації: зберегти незаповнену форму й подати пізніше."""

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import errors
from app.models import Organization, OrganizationDraft, User
from app.schemas.organizations import (
    OrganizationCreate,
    OrganizationDraftCreate,
    OrganizationDraftUpdate,
)
from app.services.cities import ensure_city_exists
from app.services.organizations import create_organization

# Скільки чернеток може бути в одного користувача: стільки ж показує профіль одним запитом,
# і таблицю не заповнити скриптом
MAX_ORGANIZATION_DRAFTS = 20


async def create_draft(
    db_session: AsyncSession, user_id: int, data: OrganizationDraftCreate
) -> OrganizationDraft:
    # Рядок користувача блокується до кінця транзакції: паралельні запити не перевищать
    # ліміт. Токен сесії переживає видалення акаунта — тоді рядка немає, і це 401
    locked_user = await db_session.scalar(
        select(User.id).where(User.id == user_id).with_for_update()
    )
    if locked_user is None:
        raise errors.not_authenticated()
    drafts = await db_session.scalar(
        select(func.count())
        .select_from(OrganizationDraft)
        .where(OrganizationDraft.created_by == user_id)
    )
    if (drafts or 0) >= MAX_ORGANIZATION_DRAFTS:
        raise errors.too_many_organization_drafts(MAX_ORGANIZATION_DRAFTS)
    if data.city_id is not None:
        await ensure_city_exists(db_session, data.city_id)
    draft = OrganizationDraft(**data.model_dump(), created_by=user_id)
    db_session.add(draft)
    await db_session.commit()
    # created_at і updated_at заповнює БД
    await db_session.refresh(draft)
    return draft


async def list_drafts(
    db_session: AsyncSession, user_id: int, *, limit: int, offset: int
) -> tuple[list[OrganizationDraft], int]:
    """Чернетки користувача, нещодавно змінені першими, і їх загальна кількість."""
    own = OrganizationDraft.created_by == user_id
    total = await db_session.scalar(select(func.count()).select_from(OrganizationDraft).where(own))
    drafts = await db_session.scalars(
        select(OrganizationDraft)
        .where(own)
        .order_by(OrganizationDraft.updated_at.desc(), OrganizationDraft.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(drafts), total or 0


async def get_draft(
    db_session: AsyncSession, user_id: int, draft_id: int, *, lock: bool = False
) -> OrganizationDraft:
    """Чернетка користувача; чужа чи неіснуюча — 404.

    lock=True — для змін: рядок заблоковано до кінця транзакції, тож паралельні подача,
    зміна чи видалення тієї самої чернетки виконуються по черзі, і подати її двічі не вийде.
    """
    query = select(OrganizationDraft).where(
        OrganizationDraft.id == draft_id, OrganizationDraft.created_by == user_id
    )
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    draft = await db_session.scalar(query)
    if draft is None:
        raise errors.organization_draft_not_found()
    return draft


async def update_draft(
    db_session: AsyncSession, user_id: int, draft_id: int, data: OrganizationDraftUpdate
) -> OrganizationDraft:
    draft = await get_draft(db_session, user_id, draft_id, lock=True)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("city_id") is not None:
        await ensure_city_exists(db_session, changes["city_id"])
    for field, value in changes.items():
        setattr(draft, field, value)
    await db_session.commit()
    # updated_at оновлює БД
    await db_session.refresh(draft)
    return draft


async def delete_draft(db_session: AsyncSession, user_id: int, draft_id: int) -> None:
    draft = await get_draft(db_session, user_id, draft_id, lock=True)
    await db_session.delete(draft)
    await db_session.commit()


def _submitted_fields(draft: OrganizationDraft) -> dict[str, object]:
    """Поля чернетки для повної перевірки. Незаповнені не передаємо, щоб обов'язкові
    отримали помилку missing, як пропущені в тілі POST /api/organizations, а не помилку типу.
    Поля, якого чернетка не зберігає (нове поле форми без колонки в organization_drafts),
    теж не передаємо: воно отримає значення за замовчуванням, а не AttributeError і 500."""
    values = {field: getattr(draft, field, None) for field in OrganizationCreate.model_fields}
    return {field: value for field, value in values.items() if value is not None}


async def submit_draft(db_session: AsyncSession, user_id: int, draft_id: int) -> Organization:
    """Подача чернетки на перевірку: та сама перевірка й те саме створення, що й
    POST /api/organizations, а чернетка видаляється в тій самій транзакції.

    Бракує полів чи вони вже некоректні — 422 з усіма помилками одразу, і чернетка лишається.
    """
    draft = await get_draft(db_session, user_id, draft_id, lock=True)
    try:
        data = OrganizationCreate.model_validate(_submitted_fields(draft))
    except ValidationError as error:
        raise errors.fields_incomplete(
            error.errors(include_url=False, include_input=False)
        ) from None
    return await create_organization(db_session, user_id, data, from_draft=draft)
