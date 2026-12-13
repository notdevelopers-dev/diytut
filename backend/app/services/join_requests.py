from datetime import UTC, datetime

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors
from app.db import search_filter, violated_constraint
from app.models import (
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    NotificationTypeEnum,
    Organization,
    OrganizationMember,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    Project,
    ProjectStatusEnum,
    User,
)
from app.models.user import USER_SEARCH_COLUMNS
from app.notifications import create_notification, delete_organization_notifications
from app.schemas.join_requests import (
    JoinRequestCounts,
    JoinRequestCreate,
    JoinRequestReview,
    JoinRequestsSort,
    OrganizationJoinRequestsFilter,
)
from app.services import project_join_requests
from app.services.organization_invitations import (
    close_pending_invitations,
    has_pending_invitation,
)
from app.services.organization_roles import get_assignable_role
from app.services.organizations import (
    ensure_organization_limit,
    get_approved_organization,
    get_system_role,
    get_user_membership,
    lock_user,
    permitted_member_ids,
    require_permission,
)

PENDING_ORGANIZATION_REQUEST_INDEX = "uq_join_requests_pending_user_organization"
# Обмеження, яке порушує вставка учасника, що вже належить до цієї організації
MEMBERSHIP_PRIMARY_KEY = "pk_organization_members"


def _organization_requests():
    return select(JoinRequest).where(JoinRequest.target == JoinRequestTargetEnum.organization)


async def _has_pending_request(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> bool:
    found = await db_session.scalar(
        _organization_requests()
        .with_only_columns(JoinRequest.id)
        .where(
            JoinRequest.user_id == user_id,
            JoinRequest.organization_id == organization_id,
            JoinRequest.status == JoinRequestStatusEnum.pending,
        )
    )
    return found is not None


async def _notify_reviewers(
    db_session: AsyncSession, organization: Organization, join_request: JoinRequest
) -> None:
    # Ті, хто може розглянути заявку: власник і ролі з правом розглядати заявки
    reviewer_ids = await db_session.scalars(
        permitted_member_ids(organization.id, OrgPermissionEnum.review_requests)
    )
    for reviewer_id in reviewer_ids:
        create_notification(
            db_session,
            reviewer_id,
            NotificationTypeEnum.join_request_received,
            "Нова заявка на вступ",
            f"До організації «{organization.name}» надійшла нова заявка на вступ.",
            payload={"organization_id": organization.id, "join_request_id": join_request.id},
            audience_organization_id=organization.id,
        )


async def create_join_request(
    db_session: AsyncSession, user_id: int, organization_id: int, data: JoinRequestCreate
) -> JoinRequest:
    # Токен сесії переживає видалення акаунта: без перевірки впали б з 500 на ключі user_id
    if await db_session.get(User, user_id) is None:
        raise errors.not_authenticated()
    # Несхвалена організація (чернетка, відхилена, заблокована) для волонтера не існує (R-07)
    organization = await get_approved_organization(db_session, organization_id)

    # Членство в інших організаціях не заважає: користувач може належати до кількох
    if await get_user_membership(db_session, user_id, organization.id) is not None:
        raise errors.already_organization_member()

    if await _has_pending_request(db_session, user_id, organization.id):
        raise errors.join_request_already_pending()
    # Організація вже кличе користувача: досить прийняти запрошення
    if await has_pending_invitation(db_session, user_id, organization.id):
        raise errors.invitation_pending()
    # Без блокування: заявку, яку не вийде прийняти, краще не подавати, а остаточно ліміт
    # перевіряє прийняття (волонтер міг тим часом вступити деінде)
    await ensure_organization_limit(db_session, user_id)

    join_request = JoinRequest(
        user_id=user_id,
        organization_id=organization.id,
        target=JoinRequestTargetEnum.organization,
        message=data.message,
    )
    db_session.add(join_request)
    # Заявка записується явно тут, а не автоматично під час запиту в _notify_reviewers: інакше
    # порушення обмежень вилетіло б поза try. Сповіщенню потрібен id заявки, і зберігаються
    # вони разом
    try:
        await db_session.flush()
        await _notify_reviewers(db_session, organization, join_request)
        await db_session.commit()
    except IntegrityError as error:
        # Паралельний запит встиг створити таку саму заявку
        await db_session.rollback()
        if violated_constraint(error) == PENDING_ORGANIZATION_REQUEST_INDEX:
            raise errors.join_request_already_pending() from error
        raise

    # status і created_at заповнює БД
    await db_session.refresh(join_request)
    return join_request


async def get_my_request(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> JoinRequest:
    """Остання заявка користувача на вступ до організації, хоч би яким був її статус."""
    join_request = await db_session.scalar(
        _organization_requests()
        .where(JoinRequest.user_id == user_id, JoinRequest.organization_id == organization_id)
        .order_by(JoinRequest.created_at.desc(), JoinRequest.id.desc())
        .limit(1)
    )
    if join_request is None:
        raise errors.join_request_not_found()
    return join_request


async def get_join_request(
    db_session: AsyncSession, user_id: int, join_request_id: int
) -> JoinRequest:
    """Одна заявка (на вступ чи на проєкт) для тих, хто розглядає заявки її організації.

    Права й відповіді — як у розгляду (review_join_request): чужа заявка для користувача
    не існує (404), учаснику без права review_requests — 403. Без блокування: лише
    читання, тож учасник із правом бачить заявку й заблокованої організації.
    """
    join_request = await db_session.get(JoinRequest, join_request_id)
    if join_request is None:
        raise errors.join_request_not_found()
    await require_permission(
        db_session,
        user_id,
        join_request.organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
        not_member=errors.join_request_not_found,
    )
    return join_request


# Заявки, які організація вже розглянула. cancelled (буває лише в заявок на проєкт) — це
# рішення волонтера чи скасування проєкту, а не організації
PROCESSED_STATUSES = (JoinRequestStatusEnum.accepted, JoinRequestStatusEnum.rejected)

FILTER_STATUSES = {
    OrganizationJoinRequestsFilter.pending: (JoinRequestStatusEnum.pending,),
    OrganizationJoinRequestsFilter.processed: PROCESSED_STATUSES,
    OrganizationJoinRequestsFilter.all: (JoinRequestStatusEnum.pending, *PROCESSED_STATUSES),
}


async def list_organization_requests(
    db_session: AsyncSession,
    organization_id: int,
    *,
    status: OrganizationJoinRequestsFilter,
    target: JoinRequestTargetEnum | None,
    search: str | None,
    sort: JoinRequestsSort,
    limit: int,
    offset: int,
) -> tuple[list[JoinRequest], int, JoinRequestCounts]:
    """Заявки для кабінету організації: на вступ і на її проєкти (target — лише одного виду,
    None — обидва). Сторінка під фільтром, total і лічильники.

    Лічильники pending і processed залежать лише від target, але не від фільтра й пошуку:
    вкладки показують їх завжди. total — скільки заявок під фільтром і пошуком, для пагінації.
    Скасованих волонтером заявок на проєкт тут немає: розглядати їх уже нічого. Немає й
    заявок на розгляді до проєкту, що вже не приймає учасників (почався, завершився чи
    прихований адміністратором): прийняти таку заявку не можна, а сама вона не закривається,
    тож інакше вічно стояла б у черзі й лічильнику. Їх видно на сторінці заявок проєкту.
    """
    now = datetime.now(UTC)
    # Те саме правило, що й project_join_requests.is_open
    open_projects = select(Project.id).where(
        Project.organization_id == organization_id,
        Project.status == ProjectStatusEnum.published,
        Project.starts_at > now,
    )
    base = select(JoinRequest).where(
        JoinRequest.organization_id == organization_id,
        or_(
            JoinRequest.status != JoinRequestStatusEnum.pending,
            JoinRequest.project_id.is_(None),
            JoinRequest.project_id.in_(open_projects),
        ),
    )
    if target is not None:
        base = base.where(JoinRequest.target == target)
    counts = dict(
        (
            await db_session.execute(
                base.with_only_columns(JoinRequest.status, func.count()).group_by(
                    JoinRequest.status
                )
            )
        ).all()
    )

    query = base.where(JoinRequest.status.in_(FILTER_STATUSES[status]))
    # Назва проєкту — бо рядок заявки на проєкт її показує
    matches = search_filter(search, *USER_SEARCH_COLUMNS, JoinRequest.message, Project.title)
    if matches is not None:
        query = (
            query.join(User, User.id == JoinRequest.user_id)
            .outerjoin(Project, Project.id == JoinRequest.project_id)
            .where(matches)
        )
        total = await db_session.scalar(select(func.count()).select_from(query.subquery()))
    else:
        total = sum(counts.get(value, 0) for value in FILTER_STATUSES[status])

    # Розглянуті — за датою рішення, щоб щойно схвалена давня заявка була на початку
    # «нових»; решта — за датою подачі (черга на розгляд за замовчуванням давніші спершу,
    # щоб ніхто не чекав вічно)
    column = (
        JoinRequest.reviewed_at
        if status == OrganizationJoinRequestsFilter.processed
        else JoinRequest.created_at
    )
    order = (
        (column.desc().nulls_last(), JoinRequest.id.desc())
        if sort == JoinRequestsSort.newest
        else (column.asc().nulls_last(), JoinRequest.id)
    )
    items = await db_session.scalars(
        query.options(
            joinedload(JoinRequest.user, innerjoin=True),
            joinedload(JoinRequest.reviewer),
            joinedload(JoinRequest.project),
        )
        .order_by(*order)
        .limit(limit)
        .offset(offset)
    )
    tab_counts = JoinRequestCounts(
        pending=counts.get(JoinRequestStatusEnum.pending, 0),
        processed=sum(counts.get(value, 0) for value in PROCESSED_STATUSES),
    )
    return list(items), total or 0, tab_counts


async def _lock_join_request(db_session: AsyncSession, join_request_id: int) -> JoinRequest | None:
    # Блокування: дві паралельні відповіді на одну заявку виконуються по черзі, і друга
    # побачить, що заявку вже розглянуто
    return await db_session.scalar(
        select(JoinRequest)
        .options(joinedload(JoinRequest.organization, innerjoin=True))
        .where(JoinRequest.id == join_request_id)
        .with_for_update(of=JoinRequest)
        .execution_options(populate_existing=True)
    )


def _notify_applicant(
    db_session: AsyncSession, join_request: JoinRequest, project: Project | None
) -> None:
    name = join_request.organization.name
    accepted = join_request.status == JoinRequestStatusEnum.accepted
    if project is None:
        subject = "вашу заявку на вступ"
    else:
        subject = f"вашу заявку на проєкт «{project.title}»"
    if accepted:
        type_ = NotificationTypeEnum.join_request_accepted
        title = "Заявку прийнято"
        message = f"Організація «{name}» прийняла {subject}."
    else:
        type_ = NotificationTypeEnum.join_request_rejected
        title = "Заявку відхилено"
        message = f"Організація «{name}» відхилила {subject}."
    create_notification(
        db_session,
        join_request.user_id,
        type_,
        title,
        message,
        payload={
            "organization_id": join_request.organization_id,
            "project_id": join_request.project_id,
            "join_request_id": join_request.id,
        },
    )


async def _accept_into_organization(
    db_session: AsyncSession,
    join_request: JoinRequest,
    reviewer: OrganizationMember,
    role_id: int | None,
) -> None:
    # Членство в інших організаціях не заважає; у цій волонтер міг з'явитися за час
    # розгляду заявки
    membership_here = await get_user_membership(
        db_session, join_request.user_id, join_request.organization_id
    )
    if membership_here is not None:
        raise errors.applicant_already_member()
    # Організацію вже заблоковано, тепер волонтера: паралельні вступи до різних організацій
    # (прийняті заявки, запрошення) рахують його членства по черзі
    await lock_user(db_session, join_request.user_id)
    await ensure_organization_limit(
        db_session, join_request.user_id, errors.applicant_too_many_organizations
    )

    organization_id = join_request.organization_id
    role = await get_system_role(db_session, organization_id, OrgMemberRoleEnum.member)
    # Базову роль новий учасник отримує й без role_id, тож і явно її може дати будь-хто, хто
    # розглядає заявки. Іншу — лише той, хто призначає ролі (задача 508), за тими ж правилами
    if role_id is not None and role_id != role.id:
        if not reviewer.role.grants(OrgPermissionEnum.assign_roles):
            raise errors.not_role_manager()
        role = await get_assignable_role(db_session, reviewer, organization_id, role_id)
    db_session.add(
        OrganizationMember(organization_id=organization_id, user_id=join_request.user_id, role=role)
    )
    # Новий учасник починає з порожнього кабінету: сповіщення з попереднього членства (зокрема
    # залишені міграцією чи створені паралельно з виходом) не повертаються знову непрочитаними
    await delete_organization_notifications(db_session, join_request.user_id, organization_id)
    # Запрошення, що могло з'явитися паралельно з заявкою, уже нема чого приймати
    await close_pending_invitations(db_session, join_request.user_id, organization_id)


async def _check_project_decision(
    db_session: AsyncSession,
    user_id: int,
    join_request: JoinRequest,
    project: Project,
    data: JoinRequestReview,
) -> None:
    """Перевірки рішення щодо заявки на проєкт (R-24): схвалених не більше, ніж місць.
    Проєкт уже заблоковано."""
    # Прихований проєкт заморожено: заявку ні прийняти, ні відхилити
    project_join_requests.ensure_not_hidden(project)
    # Відхилити можна й заявку на проєкт, що вже почався, а прийняти — лише поки він відкритий
    if data.status == JoinRequestStatusEnum.accepted:
        if not project_join_requests.is_open(project):
            raise errors.project_not_open()
        # Вимоги чи дату могли змінити вже після подання заявки: приймаємо лише тих, хто
        # відповідає поточним. Рядок проєкту заблоковано, тож вимоги не зміняться до запису.
        # На цю перевірку покладається update_project (app/services/projects.py): посилити
        # вимоги він не дає лише через схвалених учасників, а заявки на розгляді пропускає,
        # бо невідповідних волонтерів не дасть прийняти саме вона. Не прибирати
        unmet = await project_join_requests.check_applicant_requirements(
            db_session, project, join_request.user_id
        )
        if unmet == "adult_only":
            raise errors.applicant_not_adult()
        if unmet == "experience_level":
            raise errors.applicant_level_too_low()
        accepted = await project_join_requests.count_accepted(db_session, project.id)
        if accepted >= project.capacity:
            raise errors.project_full()
    if data.ignore:
        await project_join_requests.ignore_applicant(db_session, join_request, user_id)


async def review_join_request(
    db_session: AsyncSession, user_id: int, join_request_id: int, data: JoinRequestReview
) -> JoinRequest:
    # Без блокування: лише щоб дізнатися організацію заявки, а вона не змінюється
    found = await db_session.get(JoinRequest, join_request_id)
    if found is None:
        raise errors.join_request_not_found()
    # Членство саме в організації заявки, а не в організації за замовчуванням: у
    # користувача їх може бути кілька. Блокування: роль і статус організації не
    # зміняться до кінця транзакції. Чужі заявки для користувача не існують: так не видно,
    # які id зайняті
    membership = await require_permission(
        db_session,
        user_id,
        found.organization_id,
        OrgPermissionEnum.review_requests,
        errors.not_join_request_reviewer,
        lock=True,
        not_member=errors.join_request_not_found,
    )
    # Заявку блокуємо лише після організації: скасування проєкту бере їх у тому ж порядку,
    # тож розгляд і скасування не чекатимуть одне одного по колу
    join_request = await _lock_join_request(db_session, join_request_id)
    if join_request is None:
        raise errors.join_request_not_found()
    project = None
    if join_request.target == JoinRequestTargetEnum.project:
        project = await project_join_requests.lock_project(db_session, join_request.project_id)
        # Раніше за статус заявки: скасування проєкту саме закриває заявки на розгляді, і
        # «волонтер скасував заявку» було б неправдою
        if project.status == ProjectStatusEnum.cancelled:
            raise errors.project_cancelled()
    if join_request.status == JoinRequestStatusEnum.cancelled:
        raise errors.join_request_cancelled()
    if join_request.status != JoinRequestStatusEnum.pending:
        raise errors.join_request_already_reviewed()
    # Заборону подавати заявку тим, хто їх розглядає, перевіряє лише подання: учасник, який
    # отримав право review_requests уже після подання, не вирішує долю власної заявки
    if join_request.user_id == user_id:
        raise errors.cannot_review_own_request()

    if project is not None:
        if data.role_id is not None:
            raise errors.role_requires_organization_request()
        await _check_project_decision(db_session, user_id, join_request, project, data)
    elif data.ignore:
        raise errors.ignore_requires_project_request()
    elif data.status == JoinRequestStatusEnum.accepted:
        await _accept_into_organization(db_session, join_request, membership, data.role_id)

    join_request.status = data.status
    join_request.reviewed_by = user_id
    join_request.reviewed_at = datetime.now(UTC)
    _notify_applicant(db_session, join_request, project)

    # Статус заявки, новий учасник і сповіщення зберігаються в одній транзакції
    try:
        await db_session.commit()
    except IntegrityError as error:
        # Паралельний запит встиг додати волонтера до цієї організації
        await db_session.rollback()
        if violated_constraint(error) == MEMBERSHIP_PRIMARY_KEY:
            raise errors.applicant_already_member() from error
        raise

    # updated_at обчислює БД
    await db_session.refresh(join_request)
    return join_request
