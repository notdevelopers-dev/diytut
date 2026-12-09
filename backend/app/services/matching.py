"""Підбір свайпами, як у застосунках знайомств (app/models/matching.py).

- Волонтер гортає стрічку проєктів, на які може подати заявку: «так» — звичайна заявка
  (POST /projects/{id}/join-requests), «ні» — пропуск.
- Організація гортає колоду заявок на свої проєкти й на вступ: «так» і «ні» — звичайний
  розгляд заявки (PATCH /join-requests/{id}).
- Організація гортає волонтерів, що погодилися на пропозиції: «так» — запрошення на проєкт
  (app/services/invitations.py), «ні» — пропуск.

Кожна стрічка — один запит на сторінку карток: фільтри, порядок і дані карток рахуються в
SQL кількома запитами на всю сторінку, а не на кожну картку.
"""

from collections.abc import Iterable
from datetime import date

from sqlalchemy import ColumnElement, Date, and_, case, cast, delete, func, or_, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import contains_eager, joinedload

from app import errors
from app.db import violated_constraint
from app.models import (
    Attendance,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    Organization,
    OrganizationIgnoredUser,
    OrganizationMember,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectInvitation,
    ProjectSkip,
    ProjectStatusEnum,
    User,
    VolunteerSkip,
)
from app.models.experience import ExperienceLevelEnum, level_for_hours, min_hours_exclusive
from app.models.project import EVENT_TIMEZONE
from app.schemas.users import ADULT_AGE, VolunteerCardRead, latest_adult_birth_date, today_kyiv
from app.services.organizations import require_permission
from app.services.project_join_requests import (
    ensure_not_hidden,
    get_confirmed_hours,
    is_open,
    project_requests,
)
from app.services.projects import active_project_filters
from app.services.volunteers import volunteer_cards

PROJECT_SKIP_PROJECT_FOREIGN_KEY = "fk_project_skips_project_id_projects"
VOLUNTEER_SKIP_USER_FOREIGN_KEY = "fk_volunteer_skips_user_id_users"


async def count_accepted_by_project(
    db_session: AsyncSession, project_ids: Iterable[int]
) -> dict[int, int]:
    """Скільки місць кожного проєкту зайнято схваленими заявками: один запит на сторінку."""
    ids = set(project_ids)
    if not ids:
        return {}
    rows = await db_session.execute(
        project_requests()
        .with_only_columns(JoinRequest.project_id, func.count())
        .where(
            JoinRequest.project_id.in_(ids),
            JoinRequest.status == JoinRequestStatusEnum.accepted,
        )
        .group_by(JoinRequest.project_id)
    )
    counts = dict.fromkeys(ids, 0)
    counts.update({project_id: count for project_id, count in rows})
    return counts


def _adulthood_date(birth_date: date) -> date:
    """День, з якого людині ADULT_AGE років, за тим самим правилом, що й unmet_requirement:
    народжені 29 лютого в невисокосний рік дорослішають 1 березня."""
    try:
        return birth_date.replace(year=birth_date.year + ADULT_AGE)
    except ValueError:
        return date(birth_date.year + ADULT_AGE, 3, 1)


def _event_day() -> ColumnElement[date]:
    """День початку події за київським часом, як event_day у схемах."""
    return cast(func.timezone(EVENT_TIMEZONE.key, Project.starts_at), Date)


def _accepted_count() -> ColumnElement[int]:
    """Зайняті місця проєкту: корельований підзапит для умови «є вільні місця»."""
    return (
        select(func.count())
        .select_from(JoinRequest)
        .where(
            JoinRequest.project_id == Project.id,
            JoinRequest.target == JoinRequestTargetEnum.project,
            JoinRequest.status == JoinRequestStatusEnum.accepted,
        )
        .scalar_subquery()
    )


async def list_project_feed(
    db_session: AsyncSession, user_id: int, *, limit: int
) -> tuple[list[Project], dict[int, int], int]:
    """Стрічка проєктів волонтера: перші limit проєктів, зайняті місця кожного й скільки
    проєктів у стрічці загалом.

    Лише проєкти, на які заявку зараз можна подати й вона пройде перевірки
    create_project_join_request: опублікований, ще не почався, є місця, вимоги віку й рівня
    виконано, організація схвалена й не ігнорує волонтера. Без проєктів, де в нього вже є
    заявка (з будь-яким статусом) чи запрошення, пропущених і проєктів організацій, де він
    учасник. Спершу проєкти в його місті, далі онлайн, далі решта; серед них — найближчі.

    Пагінації немає: свайп прибирає проєкт зі стрічки (заявкою чи пропуском), тож наступний
    запит віддає наступні.
    """
    user = await db_session.get(User, user_id)
    # Токен сесії переживає видалення акаунта
    if user is None:
        raise errors.not_authenticated()
    hours = (await get_confirmed_hours(db_session, [user_id]))[user_id]
    levels = list(ExperienceLevelEnum)
    allowed_levels = levels[: levels.index(level_for_hours(hours)) + 1]

    filters = [
        *active_project_filters(),
        Organization.status == OrgStatusEnum.approved,
        # Заявки приймає лише проєкт, що ще не почався (is_open)
        Project.starts_at > func.now(),
        Project.experience_level.in_(allowed_levels),
        or_(Project.is_adult_only.is_(False), _event_day() >= _adulthood_date(user.birth_date)),
        _accepted_count() < Project.capacity,
        ~select(JoinRequest.id)
        .where(JoinRequest.user_id == user_id, JoinRequest.project_id == Project.id)
        .exists(),
        ~select(ProjectSkip.project_id)
        .where(ProjectSkip.user_id == user_id, ProjectSkip.project_id == Project.id)
        .exists(),
        ~select(ProjectInvitation.id)
        .where(ProjectInvitation.user_id == user_id, ProjectInvitation.project_id == Project.id)
        .exists(),
        ~select(OrganizationIgnoredUser.user_id)
        .where(
            OrganizationIgnoredUser.user_id == user_id,
            OrganizationIgnoredUser.organization_id == Project.organization_id,
        )
        .exists(),
        ~select(OrganizationMember.user_id)
        .where(
            OrganizationMember.user_id == user_id,
            OrganizationMember.organization_id == Project.organization_id,
        )
        .exists(),
    ]
    total = await db_session.scalar(
        select(func.count()).select_from(Project).join(Project.organization).where(*filters)
    )

    nearby = [(Project.is_online, 1)]
    if user.city_id is not None:
        nearby.insert(0, (Project.city_id == user.city_id, 0))
    projects = list(
        await db_session.scalars(
            select(Project)
            .join(Project.organization)
            .options(contains_eager(Project.organization))
            .where(*filters)
            .order_by(case(*nearby, else_=2), Project.starts_at, Project.id)
            .limit(limit)
        )
    )
    accepted = await count_accepted_by_project(db_session, (project.id for project in projects))
    return projects, accepted, total or 0


async def skip_project(db_session: AsyncSession, user_id: int, project_id: int) -> None:
    """«Ні» волонтера: проєкт зникає з його стрічки. Повторний пропуск нічого не змінює."""
    if await db_session.get(User, user_id) is None:
        raise errors.not_authenticated()
    # Пропустити можна лише проєкт, який видно волонтерам: інакше 404, як і для неіснуючого
    found = await db_session.scalar(
        select(Project.id)
        .join(Project.organization)
        .where(
            Project.id == project_id,
            Project.status == ProjectStatusEnum.published,
            Organization.status == OrgStatusEnum.approved,
        )
    )
    if found is None:
        raise errors.project_not_found()
    try:
        await db_session.execute(
            insert(ProjectSkip)
            .values(user_id=user_id, project_id=project_id)
            .on_conflict_do_nothing()
        )
        await db_session.commit()
    except IntegrityError as error:
        # Адміністратор видалив проєкт між перевіркою й записом
        await db_session.rollback()
        if violated_constraint(error) == PROJECT_SKIP_PROJECT_FOREIGN_KEY:
            raise errors.project_not_found() from error
        raise


async def reset_project_skips(db_session: AsyncSession, user_id: int) -> None:
    """Повертає в стрічку всі пропущені волонтером проєкти."""
    await db_session.execute(delete(ProjectSkip).where(ProjectSkip.user_id == user_id))
    await db_session.commit()


async def list_applicant_deck(
    db_session: AsyncSession,
    user_id: int,
    organization_id: int,
    *,
    project_id: int | None,
    after_id: int | None,
    limit: int,
) -> tuple[list[JoinRequest], dict[int, VolunteerCardRead], dict[int, int], int]:
    """Колода заявок організації: заявки, картки волонтерів, зайняті місця проєктів і скільки
    заявок у колоді загалом.

    Заявки на розгляді, давніші першими, як у списках заявок. Заявки на проєкт — лише поки
    його можна прийняти: опублікований і ще не почався. after_id — курсор: лише заявки, що в
    порядку колоди йдуть після неї, тож відкладена картка («пізніше») не повертається, доки
    колоду не почнуть спочатку.
    """
    # Як і списки заявок: лише з правом review_requests; читати можна й у заблокованій
    await require_permission(
        db_session,
        user_id,
        organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
    )
    filters: list[ColumnElement[bool]] = [
        JoinRequest.organization_id == organization_id,
        JoinRequest.status == JoinRequestStatusEnum.pending,
        or_(
            JoinRequest.target == JoinRequestTargetEnum.organization,
            and_(
                Project.status == ProjectStatusEnum.published,
                Project.starts_at > func.now(),
            ),
        ),
    ]
    if project_id is not None:
        # Чужий проєкт для учасника не існує, як і в списку заявок проєкту
        owner = await db_session.scalar(
            select(Project.organization_id).where(Project.id == project_id)
        )
        if owner != organization_id:
            raise errors.project_not_found()
        filters.append(JoinRequest.project_id == project_id)
    total = await db_session.scalar(
        select(func.count()).select_from(JoinRequest).outerjoin(JoinRequest.project).where(*filters)
    )

    if after_id is not None:
        cursor = (
            await db_session.execute(
                select(JoinRequest.created_at, JoinRequest.id).where(
                    JoinRequest.id == after_id, JoinRequest.organization_id == organization_id
                )
            )
        ).first()
        # Невідомий курсор (заявку видалили разом із проєктом) — колода спочатку
        if cursor is not None:
            filters.append(tuple_(JoinRequest.created_at, JoinRequest.id) > tuple_(*cursor))
    requests = list(
        await db_session.scalars(
            select(JoinRequest)
            .outerjoin(JoinRequest.project)
            .options(
                contains_eager(JoinRequest.project),
                joinedload(JoinRequest.user, innerjoin=True).joinedload(User.city),
            )
            .where(*filters)
            .order_by(JoinRequest.created_at, JoinRequest.id)
            .limit(limit)
        )
    )
    cards = await volunteer_cards(db_session, [request.user for request in requests])
    accepted = await count_accepted_by_project(
        db_session, (request.project_id for request in requests if request.project_id)
    )
    return requests, cards, accepted, total or 0


async def get_matching_project(
    db_session: AsyncSession, user_id: int, project_id: int, *, lock: bool
) -> tuple[OrganizationMember, Project]:
    """Проєкт, на який організація шукає волонтерів, і членство того, хто шукає.

    Шукати можна з правом review_requests, лише в схваленій організації і лише на проєкт, що
    приймає учасників (опублікований, ще не почався). Чужий проєкт — 404, як і неіснуючий.
    lock=True — для змін: членство й організація блокуються (require_permission).
    """
    project = await db_session.get(Project, project_id)
    if project is None:
        raise errors.project_not_found()
    membership = await require_permission(
        db_session,
        user_id,
        project.organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
        lock=lock,
        not_member=errors.project_not_found,
    )
    # Підбір показує організації чужі картки: заблокованій це не потрібно навіть для читання
    if membership.organization.status == OrgStatusEnum.blocked:
        raise errors.organization_blocked()
    if membership.organization.status != OrgStatusEnum.approved:
        raise errors.matching_requires_approval()
    ensure_not_hidden(project)
    if not is_open(project):
        raise errors.project_not_open()
    return membership, project


def _volunteer_hours() -> ColumnElement:
    """Сума підтверджених годин користувача: корельований підзапит до User."""
    return (
        select(func.coalesce(func.sum(Attendance.hours), 0))
        .where(Attendance.user_id == User.id)
        .scalar_subquery()
    )


def discoverable_volunteers(project: Project) -> list[ColumnElement[bool]]:
    """Умови SQL для User: кого організація проєкту бачить у стрічці волонтерів.

    Повнолітні, що погодилися на пропозиції й відповідають рівню проєкту (вимогу 18+ на день
    події повнолітні виконують і так). Без учасників організації, ігнорованих нею, тих, хто вже
    подавав заявку на цей проєкт чи отримав на нього запрошення, кого організація пропустила
    для цього проєкту і хто сам пропустив цей проєкт у своїй стрічці: «ні» волонтера теж
    закриває метч.
    """
    conditions: list[ColumnElement[bool]] = [
        User.open_to_offers,
        User.birth_date <= latest_adult_birth_date(today_kyiv()),
        ~select(OrganizationMember.user_id)
        .where(
            OrganizationMember.user_id == User.id,
            OrganizationMember.organization_id == project.organization_id,
        )
        .exists(),
        ~select(OrganizationIgnoredUser.user_id)
        .where(
            OrganizationIgnoredUser.user_id == User.id,
            OrganizationIgnoredUser.organization_id == project.organization_id,
        )
        .exists(),
        ~select(JoinRequest.id)
        .where(JoinRequest.user_id == User.id, JoinRequest.project_id == project.id)
        .exists(),
        ~select(ProjectInvitation.id)
        .where(ProjectInvitation.user_id == User.id, ProjectInvitation.project_id == project.id)
        .exists(),
        ~select(VolunteerSkip.user_id)
        .where(VolunteerSkip.user_id == User.id, VolunteerSkip.project_id == project.id)
        .exists(),
        ~select(ProjectSkip.user_id)
        .where(ProjectSkip.user_id == User.id, ProjectSkip.project_id == project.id)
        .exists(),
    ]
    floor = min_hours_exclusive(project.experience_level)
    if floor is not None:
        conditions.append(_volunteer_hours() > floor)
    return conditions


async def list_volunteer_deck(
    db_session: AsyncSession, user_id: int, project_id: int, *, limit: int
) -> tuple[list[VolunteerCardRead], int]:
    """Стрічка волонтерів для проєкту: перші limit карток і скільки волонтерів у ній загалом.

    Спершу волонтери з міста офлайн-проєкту, далі за підтвердженими годинами. Як і стрічка
    волонтера, без пагінації: свайп прибирає волонтера зі стрічки.
    """
    _, project = await get_matching_project(db_session, user_id, project_id, lock=False)
    conditions = discoverable_volunteers(project)
    total = await db_session.scalar(select(func.count()).select_from(User).where(*conditions))

    order: list[ColumnElement] = [_volunteer_hours().desc(), User.id]
    if not project.is_online and project.city_id is not None:
        order.insert(0, case((User.city_id == project.city_id, 0), else_=1))
    users = list(
        await db_session.scalars(
            select(User)
            .options(joinedload(User.city))
            .where(*conditions)
            .order_by(*order)
            .limit(limit)
        )
    )
    cards = await volunteer_cards(db_session, users)
    return [cards[user.id] for user in users], total or 0


async def skip_volunteer(
    db_session: AsyncSession, user_id: int, project_id: int, volunteer_id: int
) -> None:
    """«Ні» організації: волонтер зникає з її стрічки для цього проєкту."""
    await get_matching_project(db_session, user_id, project_id, lock=True)
    if await db_session.get(User, volunteer_id) is None:
        raise errors.volunteer_not_open_to_offers()
    try:
        await db_session.execute(
            insert(VolunteerSkip)
            .values(project_id=project_id, user_id=volunteer_id, skipped_by=user_id)
            .on_conflict_do_nothing()
        )
        await db_session.commit()
    except IntegrityError as error:
        # Волонтер видалив акаунт між перевіркою й записом
        await db_session.rollback()
        if violated_constraint(error) == VOLUNTEER_SKIP_USER_FOREIGN_KEY:
            raise errors.volunteer_not_open_to_offers() from error
        raise


async def reset_volunteer_skips(db_session: AsyncSession, user_id: int, project_id: int) -> None:
    """Повертає в стрічку проєкту всіх пропущених організацією волонтерів."""
    await get_matching_project(db_session, user_id, project_id, lock=True)
    await db_session.execute(delete(VolunteerSkip).where(VolunteerSkip.project_id == project_id))
    await db_session.commit()
