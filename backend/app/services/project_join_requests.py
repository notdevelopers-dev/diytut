"""Заявки волонтерів на участь у проєктах (R-23) і перевірки для їх розгляду (R-24).

Рішення організації щодо заявки ухвалює спільний для всіх заявок
app.services.join_requests.review_join_request, а перевірки проєкту бере звідси.
"""

import math
from collections.abc import Iterable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Literal, NamedTuple

from sqlalchemy import ColumnElement, Select, and_, delete, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.db import search_filter, violated_constraint
from app.models import (
    Attendance,
    Feedback,
    FeedbackTargetEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    NotificationTypeEnum,
    Organization,
    OrganizationIgnoredUser,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from app.models.experience import ExperienceLevelEnum, level_for_hours, meets_level
from app.models.project import EVENT_TIMEZONE
from app.models.user import USER_SEARCH_COLUMNS
from app.notifications import create_notification
from app.schemas.join_requests import (
    JoinRequestCreate,
    MyProjectsFilter,
    ProjectJoinRequestCounts,
)
from app.services.organizations import (
    get_user_membership,
    permitted_member_ids,
    require_permission,
)
from app.services.project_visibility import projects_with_details

ACTIVE_PROJECT_REQUEST_INDEX = "uq_join_requests_active_user_project"
PROJECT_FOREIGN_KEY = "fk_join_requests_project_id_projects"
# Вимога проєкту, якої волонтер не виконує (R-12)
UnmetRequirement = Literal["adult_only", "experience_level"]
ACTIVE_STATUSES = (JoinRequestStatusEnum.pending, JoinRequestStatusEnum.accepted)
ADULT_AGE = 18
# Пауза перед повторною заявкою на проєкт після відмови: 10 с, далі вп'ятеро довше після
# кожної наступної відмови на той самий проєкт (50 с, ~4 хв, ~21 хв, ~1,7 год, ~8,7 год,
# ~1,8 доби), але не більше тижня — його досягає восьма відмова
REAPPLY_BASE_DELAY = timedelta(seconds=10)
REAPPLY_GROWTH = 5
REAPPLY_MAX_DELAY = timedelta(weeks=1)


def project_requests():
    """Заявки на участь у проєктах, а не на вступ до організації: основа запитів до них."""
    return select(JoinRequest).where(JoinRequest.target == JoinRequestTargetEnum.project)


def _age_on(birth_date: date, day: date) -> int:
    had_birthday = (day.month, day.day) >= (birth_date.month, birth_date.day)
    return day.year - birth_date.year - (0 if had_birthday else 1)


def unmet_requirement(
    birth_date: date,
    confirmed_hours: Decimal,
    *,
    starts_at: datetime,
    is_adult_only: bool,
    experience_level: ExperienceLevelEnum,
) -> UnmetRequirement | None:
    """Яку вимогу проєкту (R-12) волонтер не виконує: вік на день початку події чи рівень.

    Вимоги передаються окремо, а не проєктом: редагування перевіряє їх до того, як
    змінити проєкт. Перевіряють подання заявки, її прийняття й редагування проєкту:
    вимоги чи дату могли змінити вже після подання.
    """
    event_day = starts_at.astimezone(EVENT_TIMEZONE).date()
    if is_adult_only and _age_on(birth_date, event_day) < ADULT_AGE:
        return "adult_only"
    if not meets_level(level_for_hours(confirmed_hours), experience_level):
        return "experience_level"
    return None


async def check_applicant_requirements(
    db_session: AsyncSession, project: Project, user_id: int
) -> UnmetRequirement | None:
    """unmet_requirement для волонтера й поточних вимог проєкту."""
    birth_date = await db_session.scalar(select(User.birth_date).where(User.id == user_id))
    hours = (await get_confirmed_hours(db_session, [user_id]))[user_id]
    return unmet_requirement(
        birth_date,
        hours,
        starts_at=project.starts_at,
        is_adult_only=project.is_adult_only,
        experience_level=project.experience_level,
    )


async def get_confirmed_hours(
    db_session: AsyncSession, user_ids: Iterable[int]
) -> dict[int, Decimal]:
    """Сума підтверджених годин кожного користувача (R-26); без участі — 0."""
    ids = set(user_ids)
    if not ids:
        return {}
    rows = await db_session.execute(
        select(Attendance.user_id, func.sum(Attendance.hours))
        .where(Attendance.user_id.in_(ids))
        .group_by(Attendance.user_id)
    )
    hours = {user_id: Decimal(0) for user_id in ids}
    hours.update({user_id: total for user_id, total in rows})
    return hours


async def count_accepted(db_session: AsyncSession, project_id: int) -> int:
    """Скільки місць проєкту вже зайнято схваленими заявками."""
    return await db_session.scalar(
        project_requests()
        .with_only_columns(func.count())
        .where(
            JoinRequest.project_id == project_id,
            JoinRequest.status == JoinRequestStatusEnum.accepted,
        )
    )


# Схвалену заявку на проєкт можна скасувати не пізніше, ніж за стільки до початку події
# (issue #58): організатор має час знайти заміну. Заявку на розгляді — до самого початку
ACCEPTED_CANCEL_LEAD = timedelta(hours=1)
# Пізно схвалену заявку (менш ніж за годину до початку) волонтер ще може скасувати
# протягом стількох хвилин після схвалення, але не після початку: про схвалення він
# дізнався лише щойно
ACCEPTED_CANCEL_GRACE = timedelta(minutes=15)


class CancelWindow(NamedTuple):
    """Чи може волонтер скасувати заявку зараз і, для схваленої, до якого часу.

    Для заявки на розгляді deadline — None: це був би час початку, а його точно бачать лише
    підтверджені учасники (R-22).
    """

    can_cancel: bool
    deadline: datetime | None


def cancel_window(join_request: JoinRequest) -> CancelWindow:
    """Вікно скасування заявки на проєкт (R-23, issue #58); проєкт має бути завантажений."""
    project = join_request.project
    # starts_at немає лише в чернетки, а заявок на чернетки не буває. Зі скасованого проєкту
    # заявку не скасувати (409): вона лишається записом про те, хто збирався прийти
    if (
        join_request.project_id is None
        or project.starts_at is None
        or project.status == ProjectStatusEnum.cancelled
    ):
        return CancelWindow(can_cancel=False, deadline=None)
    now = datetime.now(UTC)
    if join_request.status == JoinRequestStatusEnum.pending:
        return CancelWindow(can_cancel=now < project.starts_at, deadline=None)
    if join_request.status == JoinRequestStatusEnum.accepted:
        deadline = project.starts_at - ACCEPTED_CANCEL_LEAD
        if join_request.reviewed_at is not None:
            grace_until = min(join_request.reviewed_at + ACCEPTED_CANCEL_GRACE, project.starts_at)
            deadline = max(deadline, grace_until)
        return CancelWindow(can_cancel=now < deadline, deadline=deadline)
    return CancelWindow(can_cancel=False, deadline=None)


def is_open(project: Project) -> bool:
    """Чи приймає проєкт заявки: опублікований і ще не почався."""
    return project.status == ProjectStatusEnum.published and project.starts_at > datetime.now(UTC)


def ensure_not_hidden(project: Project) -> None:
    """Прихований адміністратором проєкт заморожено (задача 510): організація не змінює
    його, не розглядає заявок, не нараховує годин і не залишає відгуків про волонтерів, доки
    його не повернуть; інакше 409.

    Кожна дія організації з проєктом має викликати це після lock_project. Більшість
    проходить через lock_managed_project (app/services/projects.py), де виклик уже є; розгляд
    заявок і відгуки організації викликають його самі.
    """
    if project.status == ProjectStatusEnum.hidden:
        raise errors.project_hidden()


async def lock_project(db_session: AsyncSession, project_id: int) -> Project:
    """Блокує проєкт до кінця транзакції: паралельні рішення щодо його заявок виконуються
    по черзі й рахують зайняті місця вже з урахуванням одне одного (R-24)."""
    return await db_session.scalar(
        select(Project)
        .where(Project.id == project_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def _get_public_project(
    db_session: AsyncSession, project_id: int, *, lock: bool = False
) -> Project:
    # Проєкт несхваленої чи заблокованої організації для волонтера не існує, як і чернетка
    query = (
        select(Project)
        .join(Project.organization)
        .where(
            Project.id == project_id,
            Project.status == ProjectStatusEnum.published,
            Organization.status == OrgStatusEnum.approved,
        )
    )
    if lock:
        query = query.with_for_update(read=True, of=Project).execution_options(
            populate_existing=True
        )
    project = await db_session.scalar(query)
    if project is None:
        raise errors.project_not_found()
    return project


async def _lock_public_project(db_session: AsyncSession, project: Project) -> Project:
    """Тримає проєкт і його організацію незмінними, доки заявку не збережено: скасування
    чи редагування, що йдуть паралельно, або чекають на заявку, або вона бачить їх результат.

    Блокування спільне, тож заявки різних волонтерів не чекають одна на одну. Спершу
    організація, потім проєкт — у тому ж порядку, що й у дій організації (lock_managed_project).
    """
    await db_session.execute(
        select(Organization.id)
        .where(Organization.id == project.organization_id)
        .with_for_update(read=True)
    )
    return await _get_public_project(db_session, project.id, lock=True)


async def _latest_request(
    db_session: AsyncSession, user_id: int, project_id: int
) -> JoinRequest | None:
    return await db_session.scalar(
        project_requests()
        .where(JoinRequest.user_id == user_id, JoinRequest.project_id == project_id)
        .order_by(JoinRequest.created_at.desc(), JoinRequest.id.desc())
        .limit(1)
    )


def reapply_delay(rejections: int) -> timedelta:
    """Скільки чекати після останньої відмови, якщо відмов на цей проєкт уже rejections."""
    delay = REAPPLY_BASE_DELAY
    # Множимо, доки не впремося в межу: цикл короткий за будь-яких констант
    for _ in range(rejections - 1):
        delay *= REAPPLY_GROWTH
        if delay >= REAPPLY_MAX_DELAY:
            return REAPPLY_MAX_DELAY
    return delay


async def _reapply_times(
    db_session: AsyncSession, user_id: int, project_ids: Iterable[int]
) -> dict[int, datetime]:
    """Коли закінчиться пауза після відмов: для кожного проєкту, де вони були."""
    rows = await db_session.execute(
        project_requests()
        .with_only_columns(JoinRequest.project_id, func.count(), func.max(JoinRequest.reviewed_at))
        .where(
            JoinRequest.user_id == user_id,
            JoinRequest.project_id.in_(set(project_ids)),
            JoinRequest.status == JoinRequestStatusEnum.rejected,
            JoinRequest.reviewed_at.is_not(None),
        )
        .group_by(JoinRequest.project_id)
    )
    return {
        project_id: last_rejected_at + reapply_delay(rejections)
        for project_id, rejections, last_rejected_at in rows
    }


async def _check_reapply_delay(db_session: AsyncSession, user_id: int, project_id: int) -> None:
    reapply_at = (await _reapply_times(db_session, user_id, [project_id])).get(project_id)
    if reapply_at is None:
        return
    remaining = reapply_at - datetime.now(UTC)
    if remaining > timedelta(0):
        raise errors.reapply_too_soon(math.ceil(remaining.total_seconds()))


async def is_ignored(db_session: AsyncSession, organization_id: int, user_id: int) -> bool:
    return await db_session.get(OrganizationIgnoredUser, (organization_id, user_id)) is not None


async def ignore_applicant(
    db_session: AsyncSession, join_request: JoinRequest, ignored_by: int
) -> None:
    """Додає волонтера до ігнору організації; повторний ігнор нічого не змінює."""
    await db_session.execute(
        insert(OrganizationIgnoredUser)
        .values(
            organization_id=join_request.organization_id,
            user_id=join_request.user_id,
            ignored_by=ignored_by,
        )
        .on_conflict_do_nothing()
    )


async def list_ignored_users(
    db_session: AsyncSession,
    organization_id: int,
    *,
    limit: int,
    offset: int,
    search: str | None = None,
) -> tuple[list[OrganizationIgnoredUser], int]:
    """Ігнор організації, свіжіші спершу, і скільки всього під пошуком (ім'я чи нікнейм)."""
    query = select(OrganizationIgnoredUser).where(
        OrganizationIgnoredUser.organization_id == organization_id
    )
    matches = search_filter(search, *USER_SEARCH_COLUMNS)
    if matches is not None:
        query = query.join(User, User.id == OrganizationIgnoredUser.user_id).where(matches)
    total = await db_session.scalar(select(func.count()).select_from(query.subquery()))
    items = await db_session.scalars(
        query.options(joinedload(OrganizationIgnoredUser.user, innerjoin=True))
        .order_by(OrganizationIgnoredUser.created_at.desc(), OrganizationIgnoredUser.user_id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(items), total or 0


async def unignore_user(db_session: AsyncSession, organization_id: int, user_id: int) -> None:
    result = await db_session.execute(
        delete(OrganizationIgnoredUser).where(
            OrganizationIgnoredUser.organization_id == organization_id,
            OrganizationIgnoredUser.user_id == user_id,
        )
    )
    if result.rowcount == 0:
        raise errors.ignored_user_not_found()
    await db_session.commit()


async def _notify_organizers(
    db_session: AsyncSession,
    project: Project,
    join_request: JoinRequest,
    type_: NotificationTypeEnum,
    title: str,
    message: str,
) -> None:
    # Ті, хто розглядає заявки на проєкти: власник і ролі з правом розглядати заявки
    organizer_ids = await db_session.scalars(
        permitted_member_ids(project.organization_id, OrgPermissionEnum.review_requests)
    )
    for organizer_id in organizer_ids:
        # Автор заявки міг отримати право розглядати заявки вже після подання: про власну
        # заявку він знає й так
        if organizer_id == join_request.user_id:
            continue
        create_notification(
            db_session,
            organizer_id,
            type_,
            title,
            message,
            payload={
                "organization_id": project.organization_id,
                "project_id": project.id,
                "join_request_id": join_request.id,
            },
            audience_organization_id=project.organization_id,
        )


async def create_project_join_request(
    db_session: AsyncSession, user_id: int, project_id: int, data: JoinRequestCreate
) -> JoinRequest:
    # Токен сесії переживає видалення акаунта: без перевірки впали б з 500 на ключі user_id
    user = await db_session.get(User, user_id)
    if user is None:
        raise errors.not_authenticated()
    project = await _get_public_project(db_session, project_id)
    project = await _lock_public_project(db_session, project)
    if not is_open(project):
        raise errors.project_already_started()

    # Членство в організації не потрібне (R-23), але той, хто розглядає заявки, не подає
    # заявку сам собі: інакше сам себе й прийняв би
    membership = await get_user_membership(db_session, user_id, project.organization_id)
    if membership is not None and membership.role.grants(OrgPermissionEnum.review_requests):
        raise errors.organizer_cannot_apply()

    if await is_ignored(db_session, project.organization_id, user_id):
        raise errors.applicant_ignored()

    latest = await _latest_request(db_session, user_id, project.id)
    if latest is not None and latest.status in ACTIVE_STATUSES:
        raise errors.project_join_request_already_active()
    # Після відмови повторна заявка можлива лише після паузи, що зростає з кожною
    # відмовою: так волонтер не засипле організацію однаковими заявками
    await _check_reapply_delay(db_session, user_id, project.id)

    # Вимоги проєкту (R-12): вік на день початку події й мінімальний рівень досвіду
    unmet = await check_applicant_requirements(db_session, project, user_id)
    if unmet == "adult_only":
        raise errors.project_adult_only()
    if unmet == "experience_level":
        raise errors.experience_level_too_low()

    # Попередня перевірка: остаточно місця рахуються під час розгляду під блокуванням
    if await count_accepted(db_session, project.id) >= project.capacity:
        raise errors.project_full()

    join_request = JoinRequest(
        user_id=user_id,
        organization_id=project.organization_id,
        project_id=project.id,
        target=JoinRequestTargetEnum.project,
        message=data.message,
    )
    db_session.add(join_request)
    # Заявка записується явно тут, а не автоматично під час запиту в _notify_organizers: інакше
    # порушення обмежень вилетіло б поза try. Сповіщення зберігається разом із заявкою
    try:
        await db_session.flush()
        await _notify_organizers(
            db_session,
            project,
            join_request,
            NotificationTypeEnum.join_request_received,
            "Нова заявка на проєкт",
            f"На проєкт «{project.title}» надійшла нова заявка.",
        )
        await db_session.commit()
    except IntegrityError as error:
        # Паралельний запит встиг створити таку саму заявку
        await db_session.rollback()
        constraint = violated_constraint(error)
        if constraint == ACTIVE_PROJECT_REQUEST_INDEX:
            raise errors.project_join_request_already_active() from error
        # Адміністратор видалив проєкт між перевіркою й записом (задача 510)
        if constraint == PROJECT_FOREIGN_KEY:
            raise errors.project_not_found() from error
        raise

    # status і created_at заповнює БД
    await db_session.refresh(join_request)
    return join_request


async def get_my_request_statuses(
    db_session: AsyncSession, user_id: int, project_ids: Iterable[int]
) -> list[tuple[JoinRequest, datetime | None, CancelWindow]]:
    """Остання заявка користувача на кожен із проєктів, де вона є, коли після відмови
    можна подати нову (None — повторна заявка неможлива або не потрібна) і чи можна її
    скасувати.

    Одним запитом для всіх карток сторінки, а не запитом на кожну.
    """
    ids = set(project_ids)
    latest = list(
        await db_session.scalars(
            project_requests()
            .options(joinedload(JoinRequest.project, innerjoin=True))
            .where(JoinRequest.user_id == user_id, JoinRequest.project_id.in_(ids))
            .ext(distinct_on(JoinRequest.project_id))
            .order_by(JoinRequest.project_id, JoinRequest.created_at.desc(), JoinRequest.id.desc())
        )
    )
    # Повторна заявка можлива лише після відмови, на відкритий проєкт і поза ігнором.
    # Ігнор так виглядає звичайною відмовою, лише без часу повторної заявки
    rejected = [
        request
        for request in latest
        if request.status == JoinRequestStatusEnum.rejected and is_open(request.project)
    ]
    reapply_at: dict[int, datetime] = {}
    if rejected:
        ignored_organizations = set(
            await db_session.scalars(
                select(OrganizationIgnoredUser.organization_id).where(
                    OrganizationIgnoredUser.user_id == user_id,
                    OrganizationIgnoredUser.organization_id.in_(
                        {request.organization_id for request in rejected}
                    ),
                )
            )
        )
        times = await _reapply_times(db_session, user_id, (r.project_id for r in rejected))
        reapply_at = {
            request.project_id: times[request.project_id]
            for request in rejected
            if request.organization_id not in ignored_organizations and request.project_id in times
        }
    return [
        (request, reapply_at.get(request.project_id), cancel_window(request)) for request in latest
    ]


async def get_my_request_status(
    db_session: AsyncSession, user_id: int, project_id: int
) -> tuple[JoinRequest, datetime | None, CancelWindow]:
    """Остання заявка користувача на проєкт, хоч би яким був її статус."""
    statuses = await get_my_request_statuses(db_session, user_id, [project_id])
    if not statuses:
        raise errors.join_request_not_found()
    return statuses[0]


async def cancel_my_project_request(
    db_session: AsyncSession, user_id: int, project_id: int
) -> JoinRequest:
    """Скасування заявки волонтером; схвалена заявка звільняє місце (R-23).

    Заявку на розгляді — до початку події, схвалену — не пізніше ніж за годину до нього
    (issue #58).
    """
    # Блокування: скасування не перетнеться з рішенням організації щодо цієї ж заявки
    join_request = await db_session.scalar(
        project_requests()
        .options(joinedload(JoinRequest.project, innerjoin=True))
        .where(
            JoinRequest.user_id == user_id,
            JoinRequest.project_id == project_id,
            JoinRequest.status.in_(ACTIVE_STATUSES),
        )
        .with_for_update(of=JoinRequest)
        .execution_options(populate_existing=True)
    )
    if join_request is None:
        raise errors.join_request_not_found()
    project = join_request.project
    # Свіжий проєкт окремим запитом: поки чекали на блокування заявки, його могли скасувати,
    # а приєднаний у тому ж запиті рядок лишився б старим
    await db_session.refresh(project)
    if project.status == ProjectStatusEnum.cancelled:
        raise errors.project_cancelled()
    if project.starts_at <= datetime.now(UTC):
        raise errors.project_already_started()
    if not cancel_window(join_request).can_cancel:
        raise errors.participation_cancel_closed()

    join_request.status = JoinRequestStatusEnum.cancelled
    await _notify_organizers(
        db_session,
        project,
        join_request,
        NotificationTypeEnum.join_request_cancelled,
        "Заявку скасовано",
        f"Волонтер скасував заявку на проєкт «{project.title}».",
    )
    await db_session.commit()

    # updated_at обчислює БД
    await db_session.refresh(join_request)
    return join_request


async def list_my_project_requests(
    db_session: AsyncSession, user_id: int, *, limit: int, offset: int
) -> list[tuple[JoinRequest, bool, CancelWindow]]:
    """Заявки волонтера на проєкти, свіжіші спершу: кожна з тим, чи бачить він точний час
    проєкту (R-22: зі схваленою заявкою чи як учасник організації), і вікном скасування."""
    query = (
        project_requests()
        .options(joinedload(JoinRequest.project, innerjoin=True))
        .where(JoinRequest.user_id == user_id)
        .order_by(JoinRequest.created_at.desc(), JoinRequest.id.desc())
        .limit(limit)
        .offset(offset)
    )
    join_requests = list(await db_session.scalars(query))
    visible = await projects_with_details(
        db_session, user_id, [request.project for request in join_requests]
    )
    return [
        (request, request.project_id in visible, cancel_window(request))
        for request in join_requests
    ]


async def list_participants(
    db_session: AsyncSession, user_id: int, project_id: int, *, limit: int, offset: int
) -> tuple[list[JoinRequest], int, dict[int, Decimal]]:
    """Учасники проєкту (схвалені заявки) для його організації, їх загальна кількість і
    підтверджені години кожного. Права — як на перегляд заявок; давніші заявки спершу."""
    join_requests, hours = await list_project_requests(
        db_session,
        user_id,
        project_id,
        status=JoinRequestStatusEnum.accepted,
        limit=limit,
        offset=offset,
    )
    return join_requests, await count_accepted(db_session, project_id), hours


async def _reviewable_project(db_session: AsyncSession, user_id: int, project_id: int) -> Project:
    """Проєкт, заявки на який користувач може розглядати, інакше помилка."""
    project = await db_session.get(Project, project_id)
    # Чужий проєкт для користувача не існує: так не видно, які id зайняті
    if project is None:
        raise errors.project_not_found()
    await require_permission(
        db_session,
        user_id,
        project.organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
        not_member=errors.project_not_found,
    )
    return project


async def list_project_requests(
    db_session: AsyncSession,
    user_id: int,
    project_id: int,
    *,
    status: JoinRequestStatusEnum,
    limit: int,
    offset: int,
) -> tuple[list[JoinRequest], dict[int, Decimal]]:
    """Заявки на проєкт для його організації разом із підтвердженими годинами волонтерів.

    Давніші спершу, щоб ніхто не чекав вічно.
    """
    project = await _reviewable_project(db_session, user_id, project_id)
    query = project_requests().where(
        JoinRequest.project_id == project.id, JoinRequest.status == status
    )
    return await _requests_with_hours(db_session, query, limit=limit, offset=offset)


async def list_project_requests_page(
    db_session: AsyncSession,
    user_id: int,
    project_id: int,
    *,
    status: JoinRequestStatusEnum,
    search: str | None,
    limit: int,
    offset: int,
) -> tuple[list[JoinRequest], int, ProjectJoinRequestCounts, dict[int, Decimal]]:
    """Сторінка заявок на проєкт зі статусом, давніші спершу: заявки, скільки їх під статусом
    і пошуком (ім'я, нікнейм чи текст заявки), лічильники статусів без пошуку й підтверджені
    години волонтерів."""
    project = await _reviewable_project(db_session, user_id, project_id)
    base = project_requests().where(JoinRequest.project_id == project.id)
    by_status = dict(
        (
            await db_session.execute(
                base.with_only_columns(JoinRequest.status, func.count()).group_by(
                    JoinRequest.status
                )
            )
        ).all()
    )
    counts = ProjectJoinRequestCounts(
        **{value.value: by_status.get(value, 0) for value in JoinRequestStatusEnum}
    )

    query = base.where(JoinRequest.status == status)
    matches = search_filter(search, *USER_SEARCH_COLUMNS, JoinRequest.message)
    if matches is not None:
        query = query.join(User, User.id == JoinRequest.user_id).where(matches)
        total = await db_session.scalar(select(func.count()).select_from(query.subquery()))
    else:
        total = by_status.get(status, 0)
    join_requests, hours = await _requests_with_hours(db_session, query, limit=limit, offset=offset)
    return join_requests, total or 0, counts, hours


async def _requests_with_hours(
    db_session: AsyncSession, query: Select[tuple[JoinRequest]], *, limit: int, offset: int
) -> tuple[list[JoinRequest], dict[int, Decimal]]:
    """Сторінка заявок із запиту, давніші спершу, з волонтерами й їхніми підтвердженими
    годинами."""
    join_requests = list(
        await db_session.scalars(
            query.options(joinedload(JoinRequest.user, innerjoin=True))
            .order_by(JoinRequest.created_at, JoinRequest.id)
            .limit(limit)
            .offset(offset)
        )
    )
    hours = await get_confirmed_hours(db_session, (r.user_id for r in join_requests))
    return join_requests, hours


def _participation(
    user_id: int, which: MyProjectsFilter
) -> tuple[ColumnElement[bool], tuple[ColumnElement, ...]]:
    """Умова й порядок для списку проєктів волонтера. Запит має зовнішньо приєднати його
    Attendance."""
    accepted = Project.id.in_(
        select(JoinRequest.project_id).where(
            JoinRequest.user_id == user_id,
            JoinRequest.target == JoinRequestTargetEnum.project,
            JoinRequest.status == JoinRequestStatusEnum.accepted,
        )
    )
    # Статус за часом — те саме правило, що й Project.current_status. Приховати адміністратор
    # може лише опублікований проєкт, тож за датами прихований такий самий, як опублікований
    hidden = Project.status == ProjectStatusEnum.hidden
    if which == MyProjectsFilter.upcoming:
        running = or_(
            Project.has_current_status(ProjectStatusEnum.published),
            and_(hidden, Project.ends_at > func.now()),
        )
        condition = and_(accepted, running, Attendance.id.is_(None))
        return condition, (Project.starts_at, Project.id)

    # Зокрема завершений організатором раніше за ends_at
    finished = or_(
        Project.has_current_status(ProjectStatusEnum.completed),
        and_(hidden, Project.ends_at <= func.now()),
    )
    # Підтверджена участь, зокрема неявка з 0 годин: про неї волонтерові приходить сповіщення,
    # тож у його історії вона теж є. Без підтвердження — схвалена заявка на проєкт, що минув
    condition = or_(Attendance.id.is_not(None), and_(accepted, finished))
    # За початком, а не за ends_at: завершений кнопкою проєкт має ends_at у майбутньому й стояв
    # би вище за ті, що насправді скінчилися пізніше. Завершити можна лише після початку, тож
    # starts_at тут завжди в минулому, і це та сама дата, яку показує список
    return condition, (Project.starts_at.desc(), Project.id.desc())


class MyProjectRow(NamedTuple):
    """Проєкт волонтера й підтверджена участь у ньому, якщо вона вже є."""

    project: Project
    # None — участь ще не підтверджена
    hours: Decimal | None
    attendance_id: int | None
    # Чи залишив волонтер відгук про проєкт за цю участь; без участі — False
    has_project_feedback: bool


async def list_my_projects(
    db_session: AsyncSession, user_id: int, which: MyProjectsFilter, *, limit: int, offset: int
) -> list[MyProjectRow]:
    """Проєкти волонтера, майбутні чи пройдені, з нарахованими годинами (R-26) і станом
    відгуку про проєкт: профіль показує їх одним списком, без окремого запиту історії участі.

    upcoming — найближчі першими, completed — ті, що почалися найпізніше, першими.
    """
    condition, order = _participation(user_id, which)
    # Лише проєкти, з якими волонтер пов'язаний: так запит не перебирає всі проєкти платформи
    related = (
        select(JoinRequest.project_id)
        .where(JoinRequest.user_id == user_id, JoinRequest.target == JoinRequestTargetEnum.project)
        .union(select(Attendance.project_id).where(Attendance.user_id == user_id))
    )
    # Для рядка без участі Attendance.id — NULL, тож відгуку не знайдеться
    has_project_feedback = (
        select(Feedback.id)
        .where(
            Feedback.attendance_id == Attendance.id,
            Feedback.target == FeedbackTargetEnum.project,
        )
        .exists()
    )
    rows = await db_session.execute(
        select(Project, Attendance.hours, Attendance.id, has_project_feedback)
        .outerjoin(
            Attendance, and_(Attendance.project_id == Project.id, Attendance.user_id == user_id)
        )
        .options(joinedload(Project.organization, innerjoin=True))
        .where(Project.id.in_(related), condition)
        .order_by(*order)
        .limit(limit)
        .offset(offset)
    )
    return [MyProjectRow(*row) for row in rows]
