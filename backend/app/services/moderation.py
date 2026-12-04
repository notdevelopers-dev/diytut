"""Модерація адміністратором платформи: блокування організацій, приховування й видалення
проєктів (задача 510). Кожна дія записується в журнал (app/services/admin_actions.py)."""

from decimal import Decimal

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app import errors, storage
from app.models import (
    AdminActionEnum,
    Attendance,
    Feedback,
    JoinRequest,
    JoinRequestStatusEnum,
    NotificationTypeEnum,
    Organization,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectStatusEnum,
)
from app.notifications import (
    SUPPORT_EMAIL,
    NotificationPayload,
    create_notifications,
)
from app.services.admin import get_organization_request, lock_organization
from app.services.admin_actions import log_organization_action, log_project_action
from app.services.organizations import owner_ids, permitted_member_ids
from app.services.project_join_requests import lock_project
from app.services.projects import _escape_like

# Кінець сповіщення про рішення, яке організація може оскаржити
_QUESTIONS = f"Питання: {SUPPORT_EMAIL}."


# Текст адміністратора завжди йде останнім реченням: після нього нічого не дописуємо, тож
# його розділові знаки (чи їх відсутність) не ламають решти сповіщення. Окремим полем
# фронтенду він приходитиме з payload сповіщень (задача 507)


def _with_reason(message: str, reason: str) -> str:
    """Обов'язкова причина рішення адміністратора."""
    return f"{message} Причина: {reason}"


def _with_comment(message: str, comment: str | None) -> str:
    """Необов'язковий коментар адміністратора до скасування рішення."""
    return f"{message} Коментар адміністратора: {comment}" if comment else message


# --- Блокування організацій ---


async def block_organization(
    db_session: AsyncSession, admin_id: int, organization_id: int, reason: str
) -> Organization:
    """approved → blocked: проєкти зникають із каталогу, змінювати організацію не можна."""
    organization = await lock_organization(db_session, organization_id)
    if organization.status != OrgStatusEnum.approved:
        raise errors.organization_not_blockable()

    organization.status = OrgStatusEnum.blocked
    organization.blocked_reason = reason
    create_notifications(
        db_session,
        await db_session.scalars(owner_ids(organization.id)),
        NotificationTypeEnum.organization_blocked,
        "Організацію заблоковано",
        _with_reason(
            f"Організацію «{organization.name}» заблоковано адміністратором платформи: її "
            f"проєкти не показуються волонтерам, а змінювати організацію не можна. {_QUESTIONS}",
            reason,
        ),
        payload={"organization_id": organization.id, "reason": reason},
        audience_organization_id=organization.id,
    )
    log_organization_action(
        db_session, admin_id, AdminActionEnum.organization_blocked, organization, reason
    )
    await db_session.commit()
    return await get_organization_request(db_session, organization_id)


async def unblock_organization(
    db_session: AsyncSession, admin_id: int, organization_id: int, reason: str | None
) -> Organization:
    """blocked → approved: проєкти знову видно, якщо вони ще не завершилися."""
    organization = await lock_organization(db_session, organization_id)
    if organization.status != OrgStatusEnum.blocked:
        raise errors.organization_not_blocked()

    organization.status = OrgStatusEnum.approved
    organization.blocked_reason = None
    create_notifications(
        db_session,
        await db_session.scalars(owner_ids(organization.id)),
        NotificationTypeEnum.organization_unblocked,
        "Організацію розблоковано",
        _with_comment(
            f"Організацію «{organization.name}» розблоковано: її проєкти знову видно волонтерам.",
            reason,
        ),
        payload={"organization_id": organization.id, "reason": reason},
        audience_organization_id=organization.id,
    )
    log_organization_action(
        db_session, admin_id, AdminActionEnum.organization_unblocked, organization, reason
    )
    await db_session.commit()
    return await get_organization_request(db_session, organization_id)


# --- Модерація проєктів ---


async def list_projects(
    db_session: AsyncSession,
    *,
    status: ProjectStatusEnum | None,
    organization_id: int | None,
    search: str | None,
    limit: int,
    offset: int,
) -> tuple[list[Project], int]:
    """Усі проєкти платформи, зокрема чернетки й приховані, нові першими."""
    filters = []
    if status is not None:
        filters.append(Project.has_current_status(status))
    if organization_id is not None:
        filters.append(Project.organization_id == organization_id)
    if search and search.strip():
        filters.append(Project.title.ilike(f"%{_escape_like(search.strip())}%"))
    total = await db_session.scalar(select(func.count()).select_from(Project).where(*filters))
    projects = await db_session.scalars(
        select(Project)
        .options(joinedload(Project.organization, innerjoin=True))
        .where(*filters)
        .order_by(Project.created_at.desc(), Project.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(projects), total or 0


async def _lock_project(db_session: AsyncSession, project_id: int) -> Project:
    # Дії організації з проєктом блокують його рядок тим самим lock_project (через
    # lock_managed_project), тож вони чекають на рішення адміністратора й бачать новий статус
    project = await lock_project(db_session, project_id)
    if project is None:
        raise errors.project_not_found()
    return project


async def _get_project(db_session: AsyncSession, project_id: int) -> Project:
    """Проєкт після рішення разом з організацією, для відповіді адмінці."""
    return await db_session.scalar(
        select(Project)
        .options(joinedload(Project.organization, innerjoin=True))
        .where(Project.id == project_id)
        .execution_options(populate_existing=True)
    )


async def _project_manager_ids(db_session: AsyncSession, project: Project) -> list[int]:
    """Учасники організації проєкту з правом manage_projects: їм пишемо про рішення щодо нього."""
    result = await db_session.scalars(
        permitted_member_ids(project.organization_id, OrgPermissionEnum.manage_projects)
    )
    return list(result)


async def hide_project(
    db_session: AsyncSession, admin_id: int, project_id: int, reason: str
) -> Project:
    """published → hidden: проєкт зникає з публічних місць, а організація не може його
    змінювати, доки адміністратор не поверне його."""
    project = await _lock_project(db_session, project_id)
    if project.status != ProjectStatusEnum.published:
        raise errors.project_not_hideable()

    project.status = ProjectStatusEnum.hidden
    project.hidden_reason = reason
    create_notifications(
        db_session,
        await _project_manager_ids(db_session, project),
        NotificationTypeEnum.project_hidden,
        "Проєкт приховано",
        _with_reason(
            f"Адміністратор платформи приховав проєкт «{project.title}»: волонтери його не "
            f"бачать, а змінювати його не можна. {_QUESTIONS}",
            reason,
        ),
        payload={
            "organization_id": project.organization_id,
            "project_id": project.id,
            "reason": reason,
        },
        audience_organization_id=project.organization_id,
    )
    log_project_action(db_session, admin_id, AdminActionEnum.project_hidden, project, reason)
    await db_session.commit()
    return await _get_project(db_session, project_id)


async def unhide_project(
    db_session: AsyncSession, admin_id: int, project_id: int, reason: str | None
) -> Project:
    """hidden → published: проєкт повертається туди, де був до приховування."""
    project = await _lock_project(db_session, project_id)
    if project.status != ProjectStatusEnum.hidden:
        raise errors.project_not_hidden()

    project.status = ProjectStatusEnum.published
    project.hidden_reason = None
    create_notifications(
        db_session,
        await _project_manager_ids(db_session, project),
        NotificationTypeEnum.project_unhidden,
        "Проєкт повернено",
        _with_comment(
            f"Адміністратор платформи повернув проєкт «{project.title}»: його знову видно.",
            reason,
        ),
        payload={
            "organization_id": project.organization_id,
            "project_id": project.id,
            "reason": reason,
        },
        audience_organization_id=project.organization_id,
    )
    log_project_action(db_session, admin_id, AdminActionEnum.project_unhidden, project, reason)
    await db_session.commit()
    return await _get_project(db_session, project_id)


async def remove_project_photo(
    db_session: AsyncSession, admin_id: int, project_id: int, reason: str
) -> Project:
    """Прибирає обкладинку проєкту (задача 501), наприклад за скаргою на фото дитини без згоди
    батьків чи на чуже фото.

    Діє для будь-якого статусу проєкту й організації: прихований, завершений проєкт чи
    заблокована організація самі фото вже не змінять. Проєкт без обкладинки — не помилка, і
    тоді немає ні сповіщення, ні запису в журналі: нічого не сталося.
    """
    project = await _lock_project(db_session, project_id)
    old_key = project.cover_key
    if old_key is None:
        # Змін немає; commit лише знімає блокування
        await db_session.commit()
        return await _get_project(db_session, project_id)

    project.cover_key = None
    create_notifications(
        db_session,
        # Ті, хто може змінювати фото проєкту: саме їм треба знати, що з ним не так
        await _project_manager_ids(db_session, project),
        NotificationTypeEnum.project_photo_removed,
        "Фото проєкту видалено",
        _with_reason(
            f"Адміністратор платформи видалив обкладинку проєкту «{project.title}». {_QUESTIONS}",
            reason,
        ),
        payload={
            "organization_id": project.organization_id,
            "project_id": project.id,
            "reason": reason,
        },
        audience_organization_id=project.organization_id,
    )
    log_project_action(db_session, admin_id, AdminActionEnum.project_photo_removed, project, reason)
    await db_session.commit()
    # Файл видаляється лише після збереження: збій лишить зайвий файл, а не биту обкладинку
    await storage.delete(old_key)
    return await _get_project(db_session, project_id)


async def _affected_volunteers(
    db_session: AsyncSession, project_id: int
) -> tuple[set[int], set[int]]:
    """Волонтери, яких зачіпає видалення проєкту, і ті з них, кому нараховано понад 0 годин.

    Зачіпає тих, у кого заявка на розгляді чи схвалена, або є запис участі. Знеособлені
    записи участі (акаунт видалено) нікому не належать.
    """
    rows = await db_session.execute(
        select(Attendance.user_id, Attendance.hours).where(
            Attendance.project_id == project_id, Attendance.user_id.is_not(None)
        )
    )
    attended: dict[int, Decimal] = {user_id: hours for user_id, hours in rows}
    applicants = set(
        await db_session.scalars(
            select(JoinRequest.user_id).where(
                JoinRequest.project_id == project_id,
                JoinRequest.status.in_(
                    (JoinRequestStatusEnum.pending, JoinRequestStatusEnum.accepted)
                ),
            )
        )
    )
    credited = {user_id for user_id, hours in attended.items() if hours > 0}
    return applicants | attended.keys(), credited


async def delete_project(
    db_session: AsyncSession, admin_id: int, project_id: int, reason: str
) -> None:
    """Фізично видаляє проєкт разом із заявками, участю й відгуками.

    Години волонтера — сума його записів участі, тож нараховані за проєкт години зникають
    з балансу, а рівень може знизитися. Організацію й волонтерів із заявками на розгляді,
    схваленими заявками чи участю сповіщаємо: зміни нарахувань волонтер має бачити (критерій
    MVP №9). Усе — в одній транзакції.
    """
    # Блокування в тому ж порядку, що й у розгляду заявки та скасування проєкту: організація,
    # заявки, проєкт. Інакше, наприклад, скасування, що тримає організацію й проєкт і чекає на
    # заявки, і видалення, що тримає заявки й чекає на проєкт, заблокували б одне одного.
    # Організацію проєкту читаємо без блокування: вона в проєкту не змінюється
    organization_id = await db_session.scalar(
        select(Project.organization_id).where(Project.id == project_id)
    )
    if organization_id is None:
        raise errors.project_not_found()
    await lock_organization(db_session, organization_id)
    await db_session.execute(
        select(JoinRequest.id).where(JoinRequest.project_id == project_id).with_for_update()
    )
    project = await _lock_project(db_session, project_id)
    title = project.title
    cover_key = project.cover_key

    managers = await _project_manager_ids(db_session, project)
    # project_deleted отримують і організація (у її кабінет), і волонтери (особисто). Посилання
    # немає ні в кого: сторінки проєкту вже немає, тож project_id у payload — лише довідка
    payload: NotificationPayload = {
        "organization_id": project.organization_id,
        "project_id": project.id,
        "reason": reason,
    }
    create_notifications(
        db_session,
        managers,
        NotificationTypeEnum.project_deleted,
        "Проєкт видалено",
        _with_reason(
            f"Адміністратор платформи видалив проєкт «{title}» разом із заявками, участю й "
            f"відгуками. {_QUESTIONS}",
            reason,
        ),
        payload=payload,
        audience_organization_id=project.organization_id,
    )
    # Учасник організації, що сам був волонтером проєкту, отримує й особисте сповіщення: воно
    # в профілі волонтера, а не в кабінеті, і каже про анульовані години
    volunteers, credited = await _affected_volunteers(db_session, project.id)
    deleted = f"Адміністратор платформи видалив проєкт «{title}»."
    create_notifications(
        db_session,
        sorted(volunteers & credited),
        NotificationTypeEnum.project_deleted,
        "Проєкт видалено",
        _with_reason(f"{deleted} Години, нараховані за цей проєкт, анульовано.", reason),
        payload=payload,
    )
    create_notifications(
        db_session,
        sorted(volunteers - credited),
        NotificationTypeEnum.project_deleted,
        "Проєкт видалено",
        _with_reason(deleted, reason),
        payload=payload,
    )

    log_project_action(db_session, admin_id, AdminActionEnum.project_deleted, project, reason)
    # Залежні записи першими: зовнішні ключі на проєкт без каскаду
    attendance_ids = select(Attendance.id).where(Attendance.project_id == project.id)
    await db_session.execute(delete(Feedback).where(Feedback.attendance_id.in_(attendance_ids)))
    await db_session.execute(delete(Attendance).where(Attendance.project_id == project.id))
    await db_session.execute(delete(JoinRequest).where(JoinRequest.project_id == project.id))
    await db_session.delete(project)
    await db_session.commit()
    # Обкладинку nginx роздає прямо з диска, тож без цього вона лишилася б доступною за
    # адресою. Видаляється після збереження: збій лишить зайвий файл, а не биту обкладинку
    if cover_key is not None:
        await storage.delete(cover_key)
