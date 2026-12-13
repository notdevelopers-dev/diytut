from collections.abc import Callable
from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import ColumnElement, Select, delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors, storage
from app.db import search_filter, violated_constraint
from app.models import (
    NotificationTypeEnum,
    Organization,
    OrganizationDraft,
    OrganizationMember,
    OrganizationRole,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
    RoleEnum,
    User,
)
from app.notifications import create_notifications
from app.schemas.organizations import REVIEWED_FIELDS, OrganizationCreate, OrganizationUpdate
from app.services.cities import ensure_city_exists
from app.services.project_visibility import projects_with_details

# Скільки організацій може бути в користувача (членств з будь-якою роллю): усі вони
# приходять одним запитом GET /api/users/me/organizations (до 100) для перемикача й
# профілю. І скільки його організацій можуть водночас чекати на перевірку адміністратора:
# так один користувач не заповнить чергу адмінки
MAX_ORGANIZATIONS_PER_USER = 35
MAX_PENDING_ORGANIZATIONS = 2

# Вбудовані ролі нової організації: назва й права. Ті самі ролі міграція 0288e417c1ea
# створила організаціям, що вже були. Права власника не зберігаються: він має всі
DEFAULT_ROLES: dict[OrgMemberRoleEnum, tuple[str, tuple[OrgPermissionEnum, ...]]] = {
    OrgMemberRoleEnum.owner: ("Власник", ()),
    OrgMemberRoleEnum.admin: (
        "Адміністратор",
        (
            OrgPermissionEnum.edit_organization,
            OrgPermissionEnum.review_requests,
            OrgPermissionEnum.manage_projects,
            OrgPermissionEnum.cancel_projects,
            OrgPermissionEnum.credit_hours,
            OrgPermissionEnum.leave_reviews,
        ),
    ),
    OrgMemberRoleEnum.member: ("Учасник", ()),
}


def add_default_roles(organization: Organization) -> dict[OrgMemberRoleEnum, OrganizationRole]:
    """Додає новій організації вбудовані ролі й повертає їх за ключами.

    Лише додає записи в сесію: зберігає їх commit того, хто викликав, разом з організацією.
    """
    roles = {
        key: OrganizationRole(name=name, system_key=key, permissions=[p.value for p in rights])
        for key, (name, rights) in DEFAULT_ROLES.items()
    }
    organization.roles.extend(roles.values())
    return roles


async def get_system_role(
    db_session: AsyncSession, organization_id: int, key: OrgMemberRoleEnum
) -> OrganizationRole:
    """Вбудована роль організації; вона є в кожній, тож відсутність — помилка даних."""
    role = await db_session.scalar(
        select(OrganizationRole).where(
            OrganizationRole.organization_id == organization_id,
            OrganizationRole.system_key == key,
        )
    )
    if role is None:
        raise RuntimeError(f"Organization {organization_id} has no built-in role {key}")
    return role


def role_grants_any(*permissions: OrgPermissionEnum) -> ColumnElement[bool]:
    """SQL-умова для OrganizationRole: роль дає хоча б одне з прав, як OrganizationRole.grants."""
    return or_(
        # Права власника не зберігаються в ролі: він має всі
        OrganizationRole.system_key == OrgMemberRoleEnum.owner,
        OrganizationRole.permissions.overlap([permission.value for permission in permissions]),
    )


def permitted_member_ids(organization_id: int, permission: OrgPermissionEnum) -> Select[tuple[int]]:
    """Учасники організації з правом permission, наприклад адресати сповіщень про заявки."""
    return (
        select(OrganizationMember.user_id)
        .join(OrganizationRole, OrganizationRole.id == OrganizationMember.role_id)
        .where(
            OrganizationMember.organization_id == organization_id,
            role_grants_any(permission),
        )
        .order_by(OrganizationMember.user_id)
    )


def owner_ids(organization_id: int) -> Select[tuple[int]]:
    """Власник організації, наприклад адресат рішень адміністратора платформи щодо неї.

    Саме за роллю, а не created_by: творець міг передати власність.
    """
    return (
        select(OrganizationMember.user_id)
        .join(OrganizationRole, OrganizationRole.id == OrganizationMember.role_id)
        .where(
            OrganizationMember.organization_id == organization_id,
            OrganizationRole.system_key == OrgMemberRoleEnum.owner,
        )
        .order_by(OrganizationMember.user_id)
    )


def _memberships_query(user_id: int) -> Select[tuple[OrganizationMember]]:
    """Членства користувача разом з організаціями й ролями, від найдавнішого.

    Порядок визначає організацію за замовчуванням, тож він однаковий усюди; joined_at
    збігається в записів однієї транзакції, тому другим ключем іде id організації.
    """
    return (
        select(OrganizationMember)
        .options(
            joinedload(OrganizationMember.organization, innerjoin=True),
            joinedload(OrganizationMember.role, innerjoin=True),
        )
        .where(OrganizationMember.user_id == user_id)
        .order_by(OrganizationMember.joined_at, OrganizationMember.organization_id)
    )


async def get_user_membership(
    db_session: AsyncSession,
    user_id: int,
    organization_id: int | None = None,
    *,
    lock: bool = False,
) -> OrganizationMember | None:
    """Членство користувача в організації разом із самою організацією.

    Без organization_id — в організації за замовчуванням, тобто в тій, до якої він
    приєднався найраніше: так клієнти, що не знають про кілька організацій, і далі
    працюють з однією й тією самою.

    З lock=True рядки членства, організації й ролі блокуються до кінця транзакції: роль, її
    права й статус організації, перевірені перед зміною, не зміняться, доки зміну не збережено.
    """
    query = _memberships_query(user_id).limit(1)
    if organization_id is not None:
        query = query.where(OrganizationMember.organization_id == organization_id)
    if not lock:
        return await db_session.scalar(query)

    # Спершу окремо організація, і лише потім членство: зміни ролей і складу, тримаючи
    # організацію, блокують членства інших учасників. Якби тут, як в одному запиті,
    # спершу блокувалося членство, а потім організація, дві транзакції чекали б одна одну.
    # Організацію блокуємо, лише якщо користувач у ній є: інакше будь-хто міг би тримати
    # чужу організацію запитами з її id
    member_organization = (
        select(OrganizationMember.organization_id)
        .where(OrganizationMember.user_id == user_id)
        .order_by(OrganizationMember.joined_at, OrganizationMember.organization_id)
        .limit(1)
    )
    if organization_id is not None:
        member_organization = member_organization.where(
            OrganizationMember.organization_id == organization_id
        )
    locked_id = await db_session.scalar(
        select(Organization.id)
        .where(Organization.id == member_organization.scalar_subquery())
        .with_for_update()
    )
    if locked_id is None:
        return None
    # Свіжий знімок після очікування: членство могли видалити чи змінити йому роль
    return await db_session.scalar(
        query.where(OrganizationMember.organization_id == locked_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def get_user_memberships(
    db_session: AsyncSession,
    user_id: int,
    *,
    limit: int | None = None,
    offset: int = 0,
) -> list[OrganizationMember]:
    """Усі членства користувача в організаціях для перемикання акаунтів."""
    query = _memberships_query(user_id).offset(offset)
    if limit is not None:
        query = query.limit(limit)
    result = await db_session.scalars(query)
    return list(result.all())


EDRPOU_UNIQUE = "uq_organizations_edrpou"


async def is_edrpou_taken(
    db_session: AsyncSession, edrpou: str, *, exclude_id: int | None = None
) -> bool:
    query = select(Organization.id).where(Organization.edrpou == edrpou)
    if exclude_id is not None:
        query = query.where(Organization.id != exclude_id)
    return await db_session.scalar(query) is not None


async def _notify_platform_admins(
    db_session: AsyncSession, organization: Organization, *, resubmitted: bool
) -> None:
    """Сповіщає адміністраторів платформи про заявку на перевірку (задача 509).

    Лише додає записи в сесію: їх зберігає commit разом із самою заявкою.
    """
    admin_ids = await db_session.scalars(
        select(User.id).where(User.platform_role == RoleEnum.admin).order_by(User.id)
    )
    if resubmitted:
        type_ = NotificationTypeEnum.organization_resubmitted
        title = "Повторна заявка організації"
        message = f"Організація «{organization.name}» виправила дані й подала заявку повторно."
    else:
        type_ = NotificationTypeEnum.organization_submitted
        title = "Нова заявка організації"
        message = f"Організація «{organization.name}» чекає на перевірку."
    create_notifications(
        db_session,
        admin_ids,
        type_,
        title,
        message,
        payload={"organization_id": organization.id},
    )


async def require_membership(
    db_session: AsyncSession, user_id: int, organization_id: int | None = None
) -> OrganizationMember:
    membership = await get_user_membership(db_session, user_id, organization_id)
    if membership is None:
        raise errors.membership_not_found(organization_id)
    return membership


async def require_permission(
    db_session: AsyncSession,
    user_id: int,
    organization_id: int | None,
    permission: OrgPermissionEnum | tuple[OrgPermissionEnum, ...],
    not_permitted: Callable[[], HTTPException],
    *,
    lock: bool = False,
    not_member: Callable[[], HTTPException] | None = None,
) -> OrganizationMember:
    """Членство користувача з правом permission в організації: єдина перевірка прав.

    Кортеж прав — досить будь-якого з них (напр. список учасників для тих, хто нараховує
    години, і тих, хто лише залишає відгуки).

    Без organization_id — в організації за замовчуванням. Не учасник — not_member(), а без
    нього 404, як і для неіснуючої організації; без права — not_permitted() (403).

    lock=True — для змін: членство, організація й роль заблоковані до кінця транзакції (див.
    get_user_membership), тож перевірене не зміниться до запису, а в заблокованій організації
    змінювати нічого не можна (403). Без lock — для читання: учасник із правом бачить дані й
    заблокованої організації.
    """
    membership = await get_user_membership(db_session, user_id, organization_id, lock=lock)
    if membership is None:
        raise not_member() if not_member else errors.membership_not_found(organization_id)
    permissions = (permission,) if isinstance(permission, OrgPermissionEnum) else permission
    if not any(membership.role.grants(item) for item in permissions):
        raise not_permitted()
    if lock and membership.organization.status == OrgStatusEnum.blocked:
        raise errors.organization_blocked()
    return membership


async def lock_user(db_session: AsyncSession, user_id: int) -> User | None:
    """Блокує рядок користувача, щоб перевірки його лімітів організацій ішли по черзі.

    Створення організації, повторна подача, прийняття заявки на вступ і запрошення спершу
    блокують користувача, а вже потім рахують, тож паралельні запити не перевищать ліміт.
    FOR NO KEY UPDATE не конфліктує з перевірками зовнішніх ключів на users, які роблять
    вставки в інші таблиці (сповіщення тощо). Організацію, якщо її блокують, блокують раніше
    за користувача: так усі ці шляхи беруть блокування в одному порядку.
    """
    return await db_session.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )


async def ensure_organization_limit(
    db_session: AsyncSession,
    user_id: int,
    too_many: Callable[[int], HTTPException] = errors.too_many_organizations,
) -> None:
    """Чи може користувач стати учасником ще однієї організації: членств (з будь-якою роллю,
    у будь-якому статусі організації) менше за MAX_ORGANIZATIONS_PER_USER, інакше too_many.

    Остаточна перевірка — під lock_user: без нього паралельні вступи порахують одне й те саме.
    """
    count = await db_session.scalar(
        select(func.count()).where(OrganizationMember.user_id == user_id)
    )
    if (count or 0) >= MAX_ORGANIZATIONS_PER_USER:
        raise too_many(MAX_ORGANIZATIONS_PER_USER)


async def _ensure_pending_limit(db_session: AsyncSession, user_id: int) -> None:
    """Організацій на перевірці, якими користувач володіє, менше за MAX_PENDING_ORGANIZATIONS.

    Саме за роллю власника, як і owner_ids: не created_by, бо власність можна передати.
    Викликати під lock_user.
    """
    pending = await db_session.scalar(
        select(func.count())
        .select_from(OrganizationMember)
        .join(OrganizationRole, OrganizationRole.id == OrganizationMember.role_id)
        .join(Organization, Organization.id == OrganizationMember.organization_id)
        .where(
            OrganizationMember.user_id == user_id,
            OrganizationRole.system_key == OrgMemberRoleEnum.owner,
            Organization.status == OrgStatusEnum.pending,
        )
    )
    if (pending or 0) >= MAX_PENDING_ORGANIZATIONS:
        raise errors.too_many_pending_organizations(MAX_PENDING_ORGANIZATIONS)


async def ensure_can_create_organization(db_session: AsyncSession, user_id: int) -> None:
    # Токен сесії живе тиждень і переживає видалення акаунта: без цієї перевірки
    # такий запит упав би з 500 на зовнішньому ключі created_by
    if await lock_user(db_session, user_id) is None:
        raise errors.not_authenticated()
    await ensure_organization_limit(db_session, user_id)
    await _ensure_pending_limit(db_session, user_id)


async def create_organization(
    db_session: AsyncSession,
    user_id: int,
    data: OrganizationCreate,
    *,
    from_draft: OrganizationDraft | None = None,
) -> Organization:
    """Нова організація в статусі pending; from_draft — подана чернетка, яку видаляємо в тій
    самій транзакції: або організація створена й чернетки немає, або навпаки."""
    await ensure_can_create_organization(db_session, user_id)
    await ensure_city_exists(db_session, data.city_id)
    if data.edrpou is not None and await is_edrpou_taken(db_session, data.edrpou):
        raise errors.edrpou_taken()

    # Організація, її ролі й запис про творця-власника створюються в одній транзакції
    organization = Organization(**data.model_dump(), created_by=user_id)
    roles = add_default_roles(organization)
    organization.members.append(
        OrganizationMember(user_id=user_id, role=roles[OrgMemberRoleEnum.owner])
    )
    db_session.add(organization)
    if from_draft is not None:
        await db_session.delete(from_draft)
    try:
        # id організації потрібен для посилання у сповіщенні адміністраторам
        await db_session.flush()
        await _notify_platform_admins(db_session, organization, resubmitted=False)
        await db_session.commit()
    except IntegrityError as error:
        # Паралельний запит встиг зайняти код ЄДРПОУ
        await db_session.rollback()
        if violated_constraint(error) == EDRPOU_UNIQUE:
            raise errors.edrpou_taken() from error
        raise

    # created_at та status заповнює БД
    await db_session.refresh(organization)
    return organization


async def update_organization(
    db_session: AsyncSession, membership: OrganizationMember, data: OrganizationUpdate
) -> None:
    organization = membership.organization
    changes = data.model_dump(exclude_unset=True)
    # Назву й ЄДРПОУ перевіряє адміністратор: виправити їх можна лише після відмови, перед
    # повторною подачею. Статус не зміниться до commit: рядок заблоковано разом із членством
    if organization.status != OrgStatusEnum.rejected:
        for field in REVIEWED_FIELDS:
            if field in changes and changes[field] != getattr(organization, field):
                raise errors.organization_field_locked(field)
    if "city_id" in changes:
        await ensure_city_exists(db_session, changes["city_id"])
    edrpou = changes.get("edrpou")
    if (
        edrpou is not None
        and edrpou != organization.edrpou
        and await is_edrpou_taken(db_session, edrpou, exclude_id=organization.id)
    ):
        raise errors.edrpou_taken()

    for field, value in changes.items():
        setattr(organization, field, value)
    try:
        await db_session.commit()
    except IntegrityError as error:
        # Паралельний запит встиг зайняти код ЄДРПОУ
        await db_session.rollback()
        if violated_constraint(error) == EDRPOU_UNIQUE:
            raise errors.edrpou_taken() from error
        raise


async def _lock_own_rejected_organization(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> OrganizationMember:
    """Членство власника у відхиленій організації, заблоковане разом з організацією, для
    повторної подачі чи видалення: не учасник — 404, не власник — 403, інший статус — 409.
    Блокування не дає паралельним подачі, видаленню чи розгляду пройти обидва."""
    membership = await get_user_membership(db_session, user_id, organization_id, lock=True)
    if membership is None:
        raise errors.membership_not_found(organization_id)
    if not membership.role.is_owner:
        raise errors.not_organization_owner()
    if membership.organization.status != OrgStatusEnum.rejected:
        raise errors.organization_not_rejected()
    return membership


async def delete_organization(db_session: AsyncSession, user_id: int, organization_id: int) -> None:
    """Видалення відхиленої організації її власником (issue #130), назавжди.

    Лише власник (інакше 403), не учасник — 404, лише в статусі rejected (інакше 409), як і
    для повторної подачі. Відхилена організація ніколи не була схвалена: розглядають лише
    pending, а схвалена відхиленою не стає. Тож опублікованих проєктів, заявок, участі й
    відгуків у неї немає, а учасник лише власник: видаляються чернетки проєктів, членство,
    ролі й сама організація. Сповіщення її кабінету видаляє каскад, а журнал адміністратора
    лишається з назвою (organization_id стає NULL).
    """
    await _lock_own_rejected_organization(db_session, user_id, organization_id)

    cover_keys = list(
        await db_session.scalars(
            select(Project.cover_key).where(
                Project.organization_id == organization_id, Project.cover_key.is_not(None)
            )
        )
    )
    # Залежні записи першими: зовнішні ключі на організацію без каскаду
    await db_session.execute(delete(Project).where(Project.organization_id == organization_id))
    await db_session.execute(
        delete(OrganizationMember).where(OrganizationMember.organization_id == organization_id)
    )
    await db_session.execute(
        delete(OrganizationRole).where(OrganizationRole.organization_id == organization_id)
    )
    await db_session.execute(delete(Organization).where(Organization.id == organization_id))
    await db_session.commit()
    # Обкладинки чернеток nginx роздає прямо з диска, тож без цього вони лишилися б доступними
    # за адресою. Видаляються після збереження, як і в moderation.delete_project
    for cover_key in cover_keys:
        await storage.delete(cover_key)


async def resubmit_organization(
    db_session: AsyncSession, user_id: int, organization_id: int
) -> OrganizationMember:
    """Повторна подача відхиленої організації на перевірку: rejected → pending (задача 509).

    Лише власник; не учасник — 404, як і для неіснуючої організації. Членство й організація
    блокуються, тож паралельна подача чи розгляд не пройдуть двічі.
    """
    membership = await _lock_own_rejected_organization(db_session, user_id, organization_id)
    organization = membership.organization
    # Користувача блокуємо після організації, як і під час прийняття заявки на вступ
    await lock_user(db_session, user_id)
    await _ensure_pending_limit(db_session, user_id)

    # reviewed_* лишаються: адміністратор бачить попереднє рішення й причину відмови
    organization.status = OrgStatusEnum.pending
    # Нова подача — нове місце в черзі адмінки (нові спершу), а не дата першої подачі
    organization.submitted_at = datetime.now(UTC)
    await _notify_platform_admins(db_session, organization, resubmitted=True)
    await db_session.commit()
    return membership


async def list_approved_organizations(
    db_session: AsyncSession,
    *,
    limit: int,
    offset: int,
    city_id: int | None = None,
    search: str | None = None,
) -> tuple[list[Organization], int]:
    """Публічний каталог (R-15): лише схвалені організації, нові спершу, і їх загальна
    кількість під фільтром. `search` шукає в назві й описі без урахування регістру."""
    filters = [Organization.status == OrgStatusEnum.approved]
    if city_id is not None:
        filters.append(Organization.city_id == city_id)
    if (matches := search_filter(search, Organization.name, Organization.description)) is not None:
        filters.append(matches)
    total = await db_session.scalar(select(func.count()).select_from(Organization).where(*filters))
    organizations = await db_session.scalars(
        select(Organization)
        .where(*filters)
        .order_by(Organization.created_at.desc(), Organization.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(organizations), total or 0


async def get_approved_organization(db_session: AsyncSession, organization_id: int) -> Organization:
    # Несхвалена організація видима лише творцю через /organizations/me (R-07)
    organization = await db_session.scalar(
        select(Organization).where(
            Organization.id == organization_id,
            Organization.status == OrgStatusEnum.approved,
        )
    )
    if organization is None:
        raise errors.organization_not_found()
    return organization


async def list_published_projects(
    db_session: AsyncSession,
    organization_id: int,
    user_id: int | None,
    *,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[Project], set[int]]:
    """Опубліковані проєкти організації, подія яких ще не скінчилася, та id тих, чиї точні
    час і місце бачить користувач (R-22)."""
    query = (
        select(Project)
        .where(
            Project.organization_id == organization_id,
            Project.has_current_status(ProjectStatusEnum.published),
        )
        .order_by(Project.published_at.desc(), Project.id.desc())
        .limit(limit)
        .offset(offset)
    )
    projects = list(await db_session.scalars(query))
    return projects, await projects_with_details(db_session, user_id, projects)
