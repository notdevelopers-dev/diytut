from collections.abc import Callable, Iterable
from datetime import UTC, datetime, timedelta
from typing import Any, NamedTuple

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import contains_eager, joinedload

from app import errors
from app.db import search_filter
from app.models import (
    JoinRequest,
    JoinRequestStatusEnum,
    NotificationTypeEnum,
    Organization,
    OrganizationMember,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectCategoryEnum,
    ProjectStatusEnum,
    User,
)
from app.models.experience import ExperienceLevelEnum
from app.notifications import create_notification, create_notifications
from app.schemas.projects import (
    ProjectCreate,
    ProjectDraft,
    ProjectUpdate,
    check_publication,
    normalize_tag,
)
from app.services.cities import ensure_city_exists
from app.services.organizations import get_user_membership, require_permission
from app.services.project_join_requests import (
    ACTIVE_STATUSES,
    count_accepted,
    ensure_not_hidden,
    get_confirmed_hours,
    lock_project,
    project_requests,
    unmet_requirement,
)
from app.services.project_visibility import projects_with_details

# Скільки проєктів може мати організація до схвалення. Чернетку можна створити, щойно
# організацію подано, ще до перевірки ЄДРПОУ, і ніхто поза організацією її не бачить: без
# ліміту будь-який акаунт Google міг би заповнювати ними БД, доки не скінчиться диск
MAX_UNAPPROVED_PROJECTS = 20
# Скільки нових проєктів організація може створити за NEW_PROJECTS_PERIOD. Кожен проєкт
# може мати обкладинку до ~4 МБ, а видалити проєкт організація не може, тож ліміт обмежує
# й те, скільки місця на диску займе одна організація за добу
MAX_NEW_PROJECTS_PER_PERIOD = 20
NEW_PROJECTS_PERIOD = timedelta(hours=24)


class NotifiedChange(NamedTuple):
    """Зміна опублікованого проєкту, про яку сповіщаємо волонтерів (рішення 18.11)."""

    # Поля проєкту, зміна будь-якого з яких і є цією зміною
    fields: frozenset[str]
    # Як зміна називається в тексті сповіщення
    label: str
    # Статуси заявок, власники яких отримують сповіщення
    recipients: frozenset[JoinRequestStatusEnum]


# Дата чи час — усіх, хто збирається прийти, зокрема тих, чия заявка ще на розгляді; місце
# й кількість годин — лише схвалених. Назва, опис, сфери, хештеги та інші поля сповіщень
# не дають
NOTIFIED_CHANGES = (
    NotifiedChange(
        fields=frozenset({"starts_at", "ends_at"}),
        label="дата або час",
        recipients=frozenset({JoinRequestStatusEnum.accepted, JoinRequestStatusEnum.pending}),
    ),
    NotifiedChange(
        fields=frozenset({"is_online", "city_id", "address"}),
        label="місце",
        recipients=frozenset({JoinRequestStatusEnum.accepted}),
    ),
    NotifiedChange(
        fields=frozenset({"volunteer_hours"}),
        label="кількість волонтерських годин",
        recipients=frozenset({JoinRequestStatusEnum.accepted}),
    ),
)
# Місто й адреса офлайн-події. Місто онлайн-події потрібне лише фільтру каталогу, а адреса —
# нікому: їх зміна для волонтерів не є зміною місця, поки подія лишається онлайн
OFFLINE_LOCATION_FIELDS = frozenset({"city_id", "address"})
# Поля, від яких залежить, чи підходить волонтер проєкту (R-12): вік рахується на день
# початку події, тож ранніша дата теж може зробити учасника неповнолітнім
REQUIREMENT_FIELDS = frozenset({"is_adult_only", "experience_level", "starts_at"})
# Завершений чи скасований проєкт уже не змінюється: від нього залежать нараховані години
# й відгуки
NOT_EDITABLE_STATUSES = frozenset({ProjectStatusEnum.completed, ProjectStatusEnum.cancelled})
# Чию сторінку й відгуки бачать усі, а не лише учасники організації. Завершений — бо його
# відгуки показуються на сторінці організації (задача 512), і за назвою проєкту там має бути
# що відкрити. Заявки однаково приймає лише опублікований (is_open)
PUBLIC_STATUSES = frozenset({ProjectStatusEnum.published, ProjectStatusEnum.completed})


def active_project_filters() -> list[ColumnElement[bool]]:
    """Активний проєкт: опублікований і ще не завершився. Так його рахують каталог,
    статистика платформи й кількість проєктів у списку організацій."""
    return [Project.status == ProjectStatusEnum.published, Project.ends_at > func.now()]


def _catalog_filters() -> list[ColumnElement[bool]]:
    """Що потрапляє в каталог: активні проєкти схвалених організацій. Запит має приєднати
    Project.organization."""
    return [*active_project_filters(), Organization.status == OrgStatusEnum.approved]


async def count_active_projects(
    db_session: AsyncSession, organization_ids: Iterable[int]
) -> dict[int, int]:
    """Скільки активних проєктів у кожної з організацій (задача 507); без проєктів — немає
    в словнику. Один запит на всю сторінку списку."""
    ids = list(organization_ids)
    if not ids:
        return {}
    rows = await db_session.execute(
        select(Project.organization_id, func.count())
        .where(Project.organization_id.in_(ids), *active_project_filters())
        .group_by(Project.organization_id)
    )
    return {organization_id: count for organization_id, count in rows}


async def list_active_projects(
    db_session: AsyncSession,
    user_id: int | None,
    *,
    limit: int,
    offset: int,
    search: str | None = None,
    city_id: int | None = None,
    categories: list[ProjectCategoryEnum] | None = None,
    tags: list[str] | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    is_adult_only: bool | None = None,
    experience_level: ExperienceLevelEnum | None = None,
) -> tuple[list[Project], int, set[int]]:
    """Каталог (R-14): сторінка проєктів, їх загальна кількість під фільтром і id проєктів,
    точні час і місце яких бачить користувач (R-22).

    Кілька сфер чи хештегів — «будь-який із них»; різні фільтри разом — «усі умови».
    """
    if date_from is not None and date_to is not None and date_from > date_to:
        raise errors.invalid_period()

    filters = _catalog_filters()
    if (matches := search_filter(search, Project.title, Project.description)) is not None:
        filters.append(matches)
    if city_id is not None:
        filters.append(Project.city_id == city_id)
    # Оператор && (перетин масивів) використовує GIN-індекси на categories і tags
    if categories:
        filters.append(Project.categories.overlap(sorted(set(categories))))
    # Хештег у фільтрі нормалізуємо так само, як під час збереження: «#Толока» знайде «толока».
    # Порожні значення (?tags=) ігноруємо, щоб не відфільтрувати все
    wanted_tags = sorted({tag for raw in tags or [] if (tag := normalize_tag(raw))})
    if wanted_tags:
        filters.append(Project.tags.overlap(wanted_tags))
    # Події, що відбуваються в цей проміжок хоча б частково: багатоденний проєкт, який
    # почався раніше й ще триває, теж підходить
    if date_from is not None:
        filters.append(Project.ends_at > date_from)
    if date_to is not None:
        filters.append(Project.starts_at <= date_to)
    if is_adult_only is not None:
        filters.append(Project.is_adult_only.is_(is_adult_only))
    # Проєкти, на які волонтер цього рівня може подати заявку: вимога не вища за рівень
    if experience_level is not None:
        levels = list(ExperienceLevelEnum)
        filters.append(Project.experience_level.in_(levels[: levels.index(experience_level) + 1]))

    total = await db_session.scalar(
        select(func.count()).select_from(Project).join(Project.organization).where(*filters)
    )
    # Нові першими за часом публікації: чернетка, опублікована пізніше, теж потрапить нагору
    projects = list(
        await db_session.scalars(
            select(Project)
            .join(Project.organization)
            # Організація вже приєднана для фільтра: її назва йде в картку без окремого запиту
            .options(contains_eager(Project.organization))
            .where(*filters)
            .order_by(Project.published_at.desc(), Project.id.desc())
            .limit(limit)
            .offset(offset)
        )
    )
    return projects, total or 0, await projects_with_details(db_session, user_id, projects)


async def suggest_tags(
    db_session: AsyncSession, prefix: str, *, limit: int
) -> list[tuple[str, int]]:
    """Хештеги проєктів каталогу, що починаються з prefix, популярні першими.

    Беремо лише проєкти, які видно в каталозі: так кожна підказка знаходить проєкти, а
    хештеги чернеток лишаються в організації. Порожній prefix — найпопулярніші загалом.
    """
    project_tags = (
        select(func.unnest(Project.tags).label("tag"))
        .join(Project.organization)
        .where(*_catalog_filters())
        .subquery()
    )
    tag = project_tags.c.tag
    projects_count = func.count().label("projects_count")
    query = select(tag, projects_count).group_by(tag).order_by(projects_count.desc(), tag)
    # Хештеги зберігаються нормалізованими, тож і префікс нормалізуємо так само
    if wanted := normalize_tag(prefix):
        query = query.where(tag.startswith(wanted, autoescape=True))
    rows = await db_session.execute(query.limit(limit))
    return [(row.tag, row.projects_count) for row in rows]


def _validation_failed(error: ValidationError) -> HTTPException:
    return errors.fields_incomplete(error.errors(include_url=False, include_input=False))


def _check_publication(fields: dict[str, Any]) -> None:
    """Повна перевірка полів перед публікацією; 422 з усіма помилками одразу."""
    try:
        check_publication(fields)
    except ValidationError as error:
        raise _validation_failed(error) from None


def _check_draft(fields: dict[str, Any]) -> None:
    """Перевірка полів чернетки: заповнені поля коректні й не суперечать одне одному; 422."""
    try:
        ProjectDraft.model_validate(fields)
    except ValidationError as error:
        raise _validation_failed(error) from None


async def get_visible_project(
    db_session: AsyncSession, project_id: int, user_id: int | None
) -> tuple[Project, bool]:
    """Проєкт і те, чи бачить користувач його точні час і місце (R-22).

    Опублікований і завершений проєкт схваленої організації бачать усі (PUBLIC_STATUSES), а
    чернетку, скасований, прихований чи проєкт несхваленої організації — лише учасники його
    організації (з будь-якою роллю). Скасований проєкт схваленої організації бачить ще й
    волонтер, який подавав на нього заявку: на нього веде сповіщення про скасування. Для
    решти такого проєкту не існує: 404, а не 403.
    """
    project = await db_session.scalar(
        select(Project)
        .options(joinedload(Project.organization, innerjoin=True))
        .where(Project.id == project_id)
    )
    if project is None:
        raise errors.project_not_found()
    publicly_visible = (
        project.status in PUBLIC_STATUSES and project.organization.status == OrgStatusEnum.approved
    )
    if not publicly_visible:
        if user_id is None:
            raise errors.project_not_found()
        if await get_user_membership(db_session, user_id, project.organization_id) is not None:
            return project, True
        cancelled_for_public = (
            project.status == ProjectStatusEnum.cancelled
            and project.organization.status == OrgStatusEnum.approved
        )
        if not cancelled_for_public or not await _has_applied(db_session, user_id, project.id):
            raise errors.project_not_found()
    return project, project.id in await projects_with_details(db_session, user_id, [project])


async def _has_applied(db_session: AsyncSession, user_id: int, project_id: int) -> bool:
    """Чи подавав користувач заявку на проєкт, хоч би яким став її статус."""
    found = await db_session.scalar(
        project_requests()
        .with_only_columns(JoinRequest.id)
        .where(JoinRequest.user_id == user_id, JoinRequest.project_id == project_id)
        .limit(1)
    )
    return found is not None


async def read_project(
    db_session: AsyncSession, project_id: int, user_id: int | None
) -> tuple[Project, int, bool]:
    """Проєкт для сторінки й форми редагування разом із кількістю схвалених заявок і тим,
    чи бачить користувач точні час і місце (R-22)."""
    project, show_details = await get_visible_project(db_session, project_id, user_id)
    return project, await count_accepted(db_session, project.id), show_details


async def list_organization_projects(
    db_session: AsyncSession,
    organization_id: int,
    *,
    status: ProjectStatusEnum | None,
    search: str | None = None,
    limit: int,
    offset: int,
) -> tuple[list[Project], int]:
    """Усі проєкти організації для її кабінету, зокрема чернетки; нові спершу."""
    filters = [Project.organization_id == organization_id]
    if status is not None:
        filters.append(Project.has_current_status(status))
    # Пошук за назвою: проєктів однієї організації небагато, тож вистачає індексу за
    # organization_id без окремого триграмного
    if (matches := search_filter(search, Project.title)) is not None:
        filters.append(matches)
    total = await db_session.scalar(select(func.count()).select_from(Project).where(*filters))
    projects = await db_session.scalars(
        select(Project)
        .where(*filters)
        .order_by(Project.created_at.desc(), Project.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(projects), total


async def create_project(
    db_session: AsyncSession, user_id: int, data: ProjectCreate
) -> tuple[Project, int]:
    # Повноту полів одразу опублікованого проєкту вже перевірив ProjectCreate
    publish = data.status == ProjectStatusEnum.published
    fields = data.project_fields()

    # Блокування: роль і статус організації не зміняться, доки проєкт не збережено. Без
    # членства — 403, а не 404: дія заборонена, а не ресурс відсутній
    membership = await require_permission(
        db_session,
        user_id,
        data.organization_id,
        OrgPermissionEnum.manage_projects,
        errors.not_project_manager,
        lock=True,
        not_member=(
            errors.project_requires_membership
            if data.organization_id is not None
            else errors.project_requires_organization
        ),
    )
    # Публікувати можуть лише схвалені організації (R-12, розділ 4.3 scope). Чернетку
    # можна готувати й поки організація чекає на схвалення: її не бачить ніхто поза нею
    if publish and membership.organization.status != OrgStatusEnum.approved:
        raise errors.organization_not_approved()

    # Організація заблокована разом із членством, тож паралельні запити рахують по черзі
    await _ensure_can_create_project(db_session, membership.organization)

    if fields["city_id"] is not None:
        await ensure_city_exists(db_session, fields["city_id"])

    fields["categories"] = [category.value for category in fields["categories"]]
    project = Project(
        **fields,
        organization_id=membership.organization_id,
        status=data.status,
        published_at=func.now() if publish else None,
    )
    db_session.add(project)
    await db_session.commit()
    # created_at і published_at заповнює БД
    await db_session.refresh(project)
    # Новий проєкт: заявок на нього ще немає
    return project, 0


async def _ensure_can_create_project(db_session: AsyncSession, organization: Organization) -> None:
    """Ліміти на нові проєкти організації (див. MAX_UNAPPROVED_PROJECTS і
    MAX_NEW_PROJECTS_PER_PERIOD). Видалені адміністратором проєкти не рахуються."""
    in_organization = Project.organization_id == organization.id
    if organization.status != OrgStatusEnum.approved:
        total = await db_session.scalar(
            select(func.count()).select_from(Project).where(in_organization)
        )
        if total >= MAX_UNAPPROVED_PROJECTS:
            raise errors.too_many_unapproved_projects(MAX_UNAPPROVED_PROJECTS)
    # now() — час початку транзакції; індекс за (organization_id, created_at) покриває запит
    recent = await db_session.scalar(
        select(func.count())
        .select_from(Project)
        .where(in_organization, Project.created_at > func.now() - NEW_PROJECTS_PERIOD)
    )
    if recent >= MAX_NEW_PROJECTS_PER_PERIOD:
        raise errors.too_many_new_projects(
            MAX_NEW_PROJECTS_PER_PERIOD, NEW_PROJECTS_PERIOD // timedelta(hours=1)
        )


async def lock_managed_project(
    db_session: AsyncSession,
    user_id: int,
    project_id: int,
    permission: OrgPermissionEnum,
    not_manager: Callable[[], HTTPException],
) -> tuple[OrganizationMember, Project]:
    """Проєкт незаблокованої організації, з яким користувач має право permission.

    Членство, організація й проєкт заблоковані до кінця транзакції: роль, статус організації
    й сам проєкт не зміняться між перевірками й записом. Спершу членство, потім проєкт — у
    тому ж порядку блокує й розгляд заявок, тож паралельні запити не заблокують одне одного.
    Проєкт чужої організації, зокрема чернетку, не видно: 404, щоб не видно було й того,
    які id зайняті. Учаснику без прав — not_manager(). Прихований адміністратором проєкт
    заморожено (задача 510): будь-яка дія з ним — 409.
    """
    project = await db_session.get(Project, project_id)
    if project is None:
        raise errors.project_not_found()
    membership = await require_permission(
        db_session,
        user_id,
        project.organization_id,
        permission,
        not_manager,
        lock=True,
        not_member=errors.project_not_found,
    )
    project = await lock_project(db_session, project_id)
    if project is None:
        raise errors.project_not_found()
    ensure_not_hidden(project)
    return membership, project


async def publish_project(
    db_session: AsyncSession, user_id: int, project_id: int
) -> tuple[Project, int]:
    membership, project = await lock_managed_project(
        db_session,
        user_id,
        project_id,
        OrgPermissionEnum.manage_projects,
        errors.not_project_publisher,
    )
    if membership.organization.status != OrgStatusEnum.approved:
        raise errors.organization_not_approved()
    if project.status != ProjectStatusEnum.draft:
        raise errors.project_not_draft()

    # Чернетку зберігали з будь-якими полями: тепер усі обов'язкові мають бути заповнені
    _check_publication({field: getattr(project, field) for field in ProjectDraft.model_fields})

    project.status = ProjectStatusEnum.published
    project.published_at = func.now()
    await db_session.commit()
    # published_at і updated_at обчислює БД
    await db_session.refresh(project)
    # Заявки подають лише на опублікований проєкт, тож у щойно опублікованої чернетки їх немає
    return project, 0


async def cancel_project(
    db_session: AsyncSession, user_id: int, project_id: int, reason: str
) -> tuple[Project, int]:
    """published → cancelled, поки подія не скінчилася (R-12, R-24).

    Заявки на розгляді закриваються (cancelled), схвалені лишаються: за ними видно, хто
    збирався прийти. Власники тих і тих отримують project_cancelled з причиною.
    """
    membership, project = await lock_managed_project(
        db_session,
        user_id,
        project_id,
        OrgPermissionEnum.cancel_projects,
        errors.not_project_canceller,
    )
    # Після кінця події скасовувати нічого: проєкт уже завершений, і за ним нараховують години
    if project.current_status != ProjectStatusEnum.published:
        raise errors.project_not_cancellable()

    # Блокування: волонтер не скасує свою заявку між читанням адресатів і збереженням
    join_requests = list(
        await db_session.scalars(
            project_requests()
            .where(JoinRequest.project_id == project.id, JoinRequest.status.in_(ACTIVE_STATUSES))
            .order_by(JoinRequest.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    for join_request in join_requests:
        if join_request.status == JoinRequestStatusEnum.pending:
            join_request.status = JoinRequestStatusEnum.cancelled

    project.status = ProjectStatusEnum.cancelled
    project.cancel_reason = reason
    project.cancelled_at = func.now()
    # Причина — останнім реченням, як і причини адміністратора: після неї нічого не дописуємо
    create_notifications(
        db_session,
        [join_request.user_id for join_request in join_requests],
        NotificationTypeEnum.project_cancelled,
        "Проєкт скасовано",
        f"Організація «{membership.organization.name}» скасувала проєкт «{project.title}». "
        f"Причина: {reason}",
        # Волонтерам — особисто: кабінету організації в них немає (audience_organization_id)
        payload={
            "organization_id": project.organization_id,
            "project_id": project.id,
            "reason": reason,
        },
    )

    # Статус проєкту, заявки й сповіщення зберігаються в одній транзакції
    await db_session.commit()
    # cancelled_at і updated_at обчислює БД
    await db_session.refresh(project)
    return project, await count_accepted(db_session, project.id)


async def complete_project(
    db_session: AsyncSession, user_id: int, project_id: int
) -> tuple[Project, int]:
    """published → completed за рішенням організатора, не чекаючи ends_at.

    Лише після початку події: за завершений проєкт уже нараховують години. Після ends_at
    проєкт завершений і без цього (Project.current_status).
    """
    _, project = await lock_managed_project(
        db_session,
        user_id,
        project_id,
        OrgPermissionEnum.manage_projects,
        errors.not_project_completer,
    )
    if project.current_status != ProjectStatusEnum.published:
        raise errors.project_not_completable()
    if project.starts_at > datetime.now(UTC):
        raise errors.project_not_started()

    project.status = ProjectStatusEnum.completed
    await db_session.commit()
    # updated_at обчислює БД
    await db_session.refresh(project)
    return project, await count_accepted(db_session, project.id)


async def _notify_about_changes(
    db_session: AsyncSession, project: Project, organization_name: str, changed: set[str]
) -> None:
    """Сповіщення project_updated волонтерам, яких стосуються зміни (рішення 18.11).

    Кожен отримує одне сповіщення з переліком саме тих змін, що його стосуються. Нових
    значень у тексті немає: точні час і місце показує сторінка проєкту тим, кому їх можна
    бачити (R-22).
    """
    notified = set(changed)
    # Місто й адреса онлайн-події волонтерів не стосуються: місце змінилося, лише якщо подія
    # стала офлайн чи онлайн або змінилися місто чи адреса офлайн-події
    if project.is_online and "is_online" not in changed:
        notified -= OFFLINE_LOCATION_FIELDS
    relevant = [change for change in NOTIFIED_CHANGES if change.fields & notified]
    if not relevant:
        return
    requests = await db_session.execute(
        project_requests()
        .with_only_columns(JoinRequest.user_id, JoinRequest.status)
        .where(
            JoinRequest.project_id == project.id,
            JoinRequest.status.in_(set().union(*(change.recipients for change in relevant))),
        )
    )
    for user_id, status in requests:
        labels = [change.label for change in relevant if status in change.recipients]
        create_notification(
            db_session,
            user_id,
            NotificationTypeEnum.project_updated,
            "Зміни в проєкті",
            f"Організація «{organization_name}» оновила проєкт «{project.title}». "
            f"Змінено: {', '.join(labels)}. Подробиці — на сторінці проєкту.",
            payload={"organization_id": project.organization_id, "project_id": project.id},
        )


async def _count_participants_missing_requirements(
    db_session: AsyncSession, project_id: int, fields: dict[str, Any]
) -> int:
    """Скільки схвалених учасників не відповідали б вимогам проєкту з полями fields."""
    participants = (
        await db_session.execute(
            project_requests()
            .with_only_columns(JoinRequest.user_id, User.birth_date)
            .join(User, User.id == JoinRequest.user_id)
            .where(
                JoinRequest.project_id == project_id,
                JoinRequest.status == JoinRequestStatusEnum.accepted,
            )
        )
    ).all()
    hours = await get_confirmed_hours(db_session, [user_id for user_id, _ in participants])
    return sum(
        1
        for user_id, birth_date in participants
        if unmet_requirement(
            birth_date,
            hours[user_id],
            starts_at=fields["starts_at"],
            is_adult_only=fields["is_adult_only"],
            experience_level=fields["experience_level"],
        )
        is not None
    )


async def update_project(
    db_session: AsyncSession, user_id: int, project_id: int, data: ProjectUpdate
) -> tuple[Project, int]:
    # Блокування рядка проєкту: паралельне прийняття заявки чекає, доки зміну збережено, і
    # рахує місця вже з новою capacity, а ця зміна — з усіма вже прийнятими заявками
    membership, project = await lock_managed_project(
        db_session,
        user_id,
        project_id,
        OrgPermissionEnum.manage_projects,
        errors.not_project_editor,
    )
    if project.current_status in NOT_EDITABLE_STATUSES:
        raise errors.project_not_editable()
    published = project.status == ProjectStatusEnum.published
    # Учасники вже на події: змінювати її пізно. Чернетку з минулою датою виправити можна
    if published and project.starts_at <= datetime.now(UTC):
        raise errors.project_already_started()

    changes = data.project_changes()
    # Зв'язки між полями й повноту перевіряємо на тому, що вийде після зміни: передане поле
    # може суперечити збереженому, наприклад новий кінець — старому початку
    result = {field: getattr(project, field) for field in ProjectDraft.model_fields} | changes
    if published:
        # Повна перевірка не дасть і перенести початок у минуле: такий проєкт уже «почався»,
        # і ні виправити дату, ні скасувати заявку вже не вийшло б
        _check_publication(result)
    else:
        _check_draft(result)

    if changes.get("city_id") is not None:
        await ensure_city_exists(db_session, changes["city_id"])
    # Під блокуванням проєкту: паралельне прийняття заявки цього числа не змінить
    accepted = await count_accepted(db_session, project.id)
    if changes.get("capacity") is not None and changes["capacity"] < accepted:
        raise errors.capacity_below_accepted(accepted)

    if "categories" in changes:
        changes["categories"] = [category.value for category in changes["categories"]]
    # Те саме значення, надіслане повторно (форма шле всі поля), зміною не вважається
    changed = {field for field, value in changes.items() if getattr(project, field) != value}
    # Схвалений учасник, якому нові вимоги чи ранніша дата вже не підходять (вік, рівень),
    # не має лишитися на події, а вилучити його організатор не може: зміну відхиляємо.
    # Заявки на розгляді не заважають: прийняти тих, хто не підходить, не дасть перевірка
    # вимог у розгляді заявки (_check_project_decision в app/services/join_requests.py)
    if published and changed & REQUIREMENT_FIELDS:
        missing = await _count_participants_missing_requirements(db_session, project.id, result)
        if missing:
            raise errors.participants_miss_requirements(missing)
    for field in changed:
        setattr(project, field, changes[field])
    # У чернетки немає заявок, а її публікація зміною для волонтерів не є
    if published:
        await _notify_about_changes(db_session, project, membership.organization.name, changed)

    # Зміни й сповіщення про них зберігаються в одній транзакції
    await db_session.commit()
    # updated_at обчислює БД
    await db_session.refresh(project)
    return project, accepted
