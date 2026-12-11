import ipaddress
from datetime import date, timedelta

from sqlalchemy import ColumnElement, Date, DateTime, cast, extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.models import LoginEvent, LoginMethodEnum
from app.schemas.admin import DailyLogins, HourlyLogins, LoginStats

# Дні для статистики рахуються за київським часом, а не за UTC
STATS_TIMEZONE = "Europe/Kyiv"
DEFAULT_STATS_DAYS = 30
MAX_STATS_DAYS = 366


def _valid_ip(host: str | None) -> str | None:
    """IP клієнта або None, якщо це не IP (наприклад, «testclient» у тестах)."""
    if host is None:
        return None
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        return None


async def record_login(
    db_session: AsyncSession, user_id: int, method: LoginMethodEnum, ip: str | None
) -> None:
    """Записує успішний вхід. Невдалі спроби не записуються (див. README)."""
    db_session.add(LoginEvent(user_id=user_id, method=method, ip=_valid_ip(ip)))
    await db_session.commit()


async def list_recent_logins(
    db_session: AsyncSession, limit: int, offset: int
) -> tuple[list[LoginEvent], int]:
    """Останні входи, свіжіші першими, разом із користувачем (якщо акаунт ще існує)."""
    total = await db_session.scalar(select(func.count()).select_from(LoginEvent))
    events = await db_session.scalars(
        select(LoginEvent)
        .options(joinedload(LoginEvent.user))
        .order_by(LoginEvent.created_at.desc(), LoginEvent.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(events), total


def _local_midnight(day: date):
    """Початок дня day за київським часом як timestamptz: так працює індекс по created_at."""
    # timezone() з timestamp без часового поясу трактує його як місцевий час у STATS_TIMEZONE
    return func.timezone(STATS_TIMEZONE, cast(day, DateTime()))


async def _today(db_session: AsyncSession) -> date:
    return await db_session.scalar(select(cast(func.timezone(STATS_TIMEZONE, func.now()), Date)))


# Межі дат періоду: арифметика з крайніми датами (date_to + 1 день, date_to - 29 днів)
# виходила б за межі datetime.date і падала з 500
MIN_STATS_DATE = date(2000, 1, 1)
MAX_STATS_DATE = date(2099, 12, 31)


def _check_stats_date(field: str, value: date | None) -> None:
    if value is not None and not MIN_STATS_DATE <= value <= MAX_STATS_DATE:
        raise errors.date_out_of_range(field, MIN_STATS_DATE.year, MAX_STATS_DATE.year)


async def _resolve_period(
    db_session: AsyncSession, date_from: date | None, date_to: date | None
) -> tuple[date, date]:
    _check_stats_date("date_from", date_from)
    _check_stats_date("date_to", date_to)
    if date_to is None:
        date_to = await _today(db_session)
    if date_from is None:
        date_from = date_to - timedelta(days=DEFAULT_STATS_DAYS - 1)
    if date_from > date_to:
        raise errors.invalid_period()
    if (date_to - date_from).days + 1 > MAX_STATS_DAYS:
        raise errors.period_too_long(MAX_STATS_DAYS)
    return date_from, date_to


async def get_login_stats(
    db_session: AsyncSession, date_from: date | None, date_to: date | None
) -> LoginStats:
    """Входи за період [date_from, date_to]: усього, унікальних користувачів, по днях і, для
    одного дня, по годинах. Без дат — останні DEFAULT_STATS_DAYS днів."""
    date_from, date_to = await _resolve_period(db_session, date_from, date_to)
    in_period = (
        LoginEvent.created_at >= _local_midnight(date_from),
        LoginEvent.created_at < _local_midnight(date_to + timedelta(days=1)),
    )
    total, unique_users = (
        await db_session.execute(
            select(func.count(), func.count(LoginEvent.user_id.distinct())).where(*in_period)
        )
    ).one()

    day = cast(func.timezone(STATS_TIMEZONE, LoginEvent.created_at), Date).label("day")
    rows = await db_session.execute(
        select(day, func.count(), func.count(LoginEvent.user_id.distinct()))
        .where(*in_period)
        .group_by(day)
    )
    by_day = {row_day: (logins, users) for row_day, logins, users in rows.all()}
    days = []
    for shift in range((date_to - date_from).days + 1):
        current = date_from + timedelta(days=shift)
        logins, users = by_day.get(current, (0, 0))
        days.append(DailyLogins(date=current, logins=logins, unique_users=users))

    return LoginStats(
        date_from=date_from,
        date_to=date_to,
        timezone=STATS_TIMEZONE,
        total_logins=total,
        unique_users=unique_users,
        days=days,
        hours=await _by_hour(db_session, in_period) if date_from == date_to else None,
    )


async def _by_hour(
    db_session: AsyncSession, in_period: tuple[ColumnElement[bool], ...]
) -> list[HourlyLogins]:
    """Входи за один день по годинах (issue #76): з одним стовпчиком на день графік «Сьогодні»
    нічого не показує. Години — за київським часом; у день переходу на зимовий час дві
    години 03:00 зливаються в одну, а в день переходу на літній одна година порожня."""
    hour = extract("hour", func.timezone(STATS_TIMEZONE, LoginEvent.created_at)).label("hour")
    rows = await db_session.execute(
        select(hour, func.count(), func.count(LoginEvent.user_id.distinct()))
        .where(*in_period)
        .group_by(hour)
    )
    by_hour = {int(row_hour): (logins, users) for row_hour, logins, users in rows.all()}
    hours = []
    for h in range(24):
        logins, users = by_hour.get(h, (0, 0))
        hours.append(HourlyLogins(hour=h, logins=logins, unique_users=users))
    return hours
