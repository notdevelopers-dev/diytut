from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import ColumnElement, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import QueryableAttribute

from app.config import settings

engine = create_async_engine(settings.database_url, pool_pre_ping=True)
DbSessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db_session() -> AsyncIterator[AsyncSession]:
    async with DbSessionLocal() as db_session:
        yield db_session


DbSessionDep = Annotated[AsyncSession, Depends(get_db_session)]


def violated_constraint(error: IntegrityError) -> str | None:
    """Назва обмеження БД, яке порушив запис, якщо asyncpg її повідомив."""
    return getattr(error.orig.__cause__, "constraint_name", None)


def escape_like(value: str) -> str:
    """Екранує %, _ і \\, щоб пошуковий запит не працював як шаблон LIKE."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def search_filter(
    search: str | None, *columns: QueryableAttribute[str]
) -> ColumnElement[bool] | None:
    """Умова «запит є частиною хоча б однієї з колонок» без урахування регістру, або None,
    якщо запит порожній. %, _ і \\ у запиті шукаються буквально (escape_like)."""
    if search is None or not (term := search.strip()):
        return None
    pattern = f"%{escape_like(term)}%"
    return or_(*(column.ilike(pattern) for column in columns))
