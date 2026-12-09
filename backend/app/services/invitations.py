"""Запрошення організацій волонтерам на проєкти: «так» організації в підборі.

Прийняте запрошення — метч: у тій самій транзакції з'являється схвалена заявка на проєкт,
тож далі волонтер — звичайний учасник (години, відгуки, скасування участі).
"""

from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import contains_eager, joinedload

from app import errors
from app.db import violated_constraint
from app.models import (
    InvitationStatusEnum,
    JoinRequest,
    JoinRequestStatusEnum,
    JoinRequestTargetEnum,
    NotificationTypeEnum,
    Organization,
    OrgPermissionEnum,
    OrgStatusEnum,
    Project,
    ProjectInvitation,
    ProjectSkip,
    ProjectStatusEnum,
    User,
)
from app.notifications import create_notification, create_notifications
from app.schemas.matching import InvitationCreate
from app.schemas.users import VolunteerCardRead, latest_adult_birth_date, today_kyiv
from app.services.matching import count_accepted_by_project, get_matching_project
from app.services.organizations import (
    get_user_membership,
    permitted_member_ids,
    require_permission,
)
from app.services.project_join_requests import (
    ACTIVE_PROJECT_REQUEST_INDEX,
    ACTIVE_STATUSES,
    check_applicant_requirements,
    count_accepted,
    is_ignored,
    is_open,
    lock_project,
    project_requests,
)
from app.services.project_visibility import projects_with_details
from app.services.volunteers import volunteer_cards

INVITATION_UNIQUE = "uq_project_invitations_project_id_user_id"
INVITATION_USER_FOREIGN_KEY = "fk_project_invitations_user_id_users"


async def create_invitation(
    db_session: AsyncSession, user_id: int, project_id: int, data: InvitationCreate
) -> ProjectInvitation:
    """Запрошення волонтера на проєкт від того, хто розглядає заявки організації.

    Запросити можна того, кого організація бачила б у стрічці волонтерів
    (discoverable_volunteers), окрім власного пропуску: організація може передумати.
    """
    # Організація й членство, потім проєкт — той самий порядок блокувань, що й у розгляду
    # заявок: місця й стан проєкту не зміняться до запису
    membership, _ = await get_matching_project(db_session, user_id, project_id, lock=True)
    project = await lock_project(db_session, project_id)
    if project is None:
        raise errors.project_not_found()
    if not is_open(project):
        raise errors.project_not_open()

    volunteer = await db_session.get(User, data.user_id)
    if (
        volunteer is None
        or not volunteer.open_to_offers
        or volunteer.birth_date > latest_adult_birth_date(today_kyiv())
        # «Ні» волонтера цьому проєкту закриває метч; відповідь та сама, щоб пропуск не було видно
        or await db_session.get(ProjectSkip, (volunteer.id, project.id)) is not None
    ):
        raise errors.volunteer_not_open_to_offers()
    if await get_user_membership(db_session, volunteer.id, project.organization_id) is not None:
        raise errors.applicant_already_member()
    if await is_ignored(db_session, project.organization_id, volunteer.id):
        raise errors.volunteer_ignored()
    applied = await db_session.scalar(
        project_requests()
        .with_only_columns(JoinRequest.id)
        .where(JoinRequest.user_id == volunteer.id, JoinRequest.project_id == project.id)
        .limit(1)
    )
    if applied is not None:
        raise errors.volunteer_already_applied()
    invited = await db_session.scalar(
        select(ProjectInvitation.id).where(
            ProjectInvitation.user_id == volunteer.id, ProjectInvitation.project_id == project.id
        )
    )
    if invited is not None:
        raise errors.invitation_already_sent()
    # Повнолітні виконують вимогу 18+ і так, лишається рівень
    unmet = await check_applicant_requirements(db_session, project, volunteer.id)
    if unmet == "adult_only":
        raise errors.applicant_not_adult()
    if unmet == "experience_level":
        raise errors.applicant_level_too_low()
    if await count_accepted(db_session, project.id) >= project.capacity:
        raise errors.project_full()

    invitation = ProjectInvitation(
        project_id=project.id,
        organization_id=project.organization_id,
        user_id=volunteer.id,
        invited_by=user_id,
        message=data.message,
    )
    db_session.add(invitation)
    create_notification(
        db_session,
        volunteer.id,
        NotificationTypeEnum.project_invitation_received,
        "Запрошення на проєкт",
        f"Організація «{membership.organization.name}» запрошує вас на проєкт «{project.title}».",
        payload={"organization_id": project.organization_id, "project_id": project.id},
    )
    try:
        await db_session.commit()
    except IntegrityError as error:
        # Паралельний запит встиг запросити того самого волонтера, або той видалив акаунт
        await db_session.rollback()
        constraint = violated_constraint(error)
        if constraint == INVITATION_UNIQUE:
            raise errors.invitation_already_sent() from error
        if constraint == INVITATION_USER_FOREIGN_KEY:
            raise errors.volunteer_not_open_to_offers() from error
        raise

    # status і created_at заповнює БД
    await db_session.refresh(invitation)
    return invitation


async def list_sent_invitations(
    db_session: AsyncSession, user_id: int, project_id: int, *, limit: int, offset: int
) -> tuple[list[ProjectInvitation], dict[int, VolunteerCardRead], int]:
    """Запрошення на проєкт для його організації, нові першими, з картками волонтерів.

    Права — як на перегляд заявок проєкту: review_requests, чужий проєкт — 404.
    """
    project = await db_session.get(Project, project_id)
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
    total = await db_session.scalar(
        select(func.count())
        .select_from(ProjectInvitation)
        .where(ProjectInvitation.project_id == project_id)
    )
    invitations = list(
        await db_session.scalars(
            select(ProjectInvitation)
            .options(joinedload(ProjectInvitation.user, innerjoin=True).joinedload(User.city))
            .where(ProjectInvitation.project_id == project_id)
            .order_by(ProjectInvitation.created_at.desc(), ProjectInvitation.id.desc())
            .limit(limit)
            .offset(offset)
        )
    )
    cards = await volunteer_cards(db_session, [invitation.user for invitation in invitations])
    return invitations, cards, total or 0


def _can_respond(invitation: ProjectInvitation) -> bool:
    """Чи можна ще відповісти на запрошення; проєкт з організацією мають бути завантажені."""
    return (
        invitation.status == InvitationStatusEnum.pending
        and is_open(invitation.project)
        and invitation.project.organization.status == OrgStatusEnum.approved
    )


async def list_my_invitations(
    db_session: AsyncSession, user_id: int, *, pending: bool, limit: int, offset: int
) -> tuple[list[tuple[ProjectInvitation, int, bool, bool]], int]:
    """Запрошення волонтера, нові першими: кожне з зайнятими місцями проєкту, чи бачить він
    точний час (R-22) і чи можна ще відповісти; і скільки їх загалом.

    pending=True — лише ті, на які ще можна відповісти (як _can_respond).
    """
    filters = [ProjectInvitation.user_id == user_id]
    if pending:
        filters += [
            ProjectInvitation.status == InvitationStatusEnum.pending,
            Project.status == ProjectStatusEnum.published,
            Project.starts_at > func.now(),
            Organization.status == OrgStatusEnum.approved,
        ]
    total = await db_session.scalar(
        select(func.count())
        .select_from(ProjectInvitation)
        .join(ProjectInvitation.project)
        .join(Project.organization)
        .where(*filters)
    )
    invitations = list(
        await db_session.scalars(
            select(ProjectInvitation)
            .join(ProjectInvitation.project)
            .join(Project.organization)
            .options(contains_eager(ProjectInvitation.project).contains_eager(Project.organization))
            .where(*filters)
            .order_by(ProjectInvitation.created_at.desc(), ProjectInvitation.id.desc())
            .limit(limit)
            .offset(offset)
        )
    )
    projects = [invitation.project for invitation in invitations]
    accepted = await count_accepted_by_project(db_session, (project.id for project in projects))
    visible = await projects_with_details(db_session, user_id, projects)
    return [
        (
            invitation,
            accepted[invitation.project_id],
            invitation.project_id in visible,
            _can_respond(invitation),
        )
        for invitation in invitations
    ], total or 0


async def _lock_my_invitation(
    db_session: AsyncSession, user_id: int, invitation_id: int
) -> ProjectInvitation:
    invitation = await db_session.scalar(
        select(ProjectInvitation)
        .where(ProjectInvitation.id == invitation_id, ProjectInvitation.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    # Чуже запрошення для користувача не існує
    if invitation is None:
        raise errors.invitation_not_found()
    if invitation.status != InvitationStatusEnum.pending:
        raise errors.invitation_already_answered()
    return invitation


async def accept_invitation(
    db_session: AsyncSession, user_id: int, invitation_id: int
) -> tuple[ProjectInvitation, JoinRequest]:
    """Волонтер приймає запрошення: схвалена заявка на проєкт (метч).

    Перевірки — як у подання заявки й її прийняття організацією: проєкт приймає учасників,
    вимоги віку й рівня, ігнор, вільні місця. Заявку на розгляді на цей самий проєкт
    запрошення схвалює, а не створює другу.
    """
    if await db_session.get(User, user_id) is None:
        raise errors.not_authenticated()
    found = await db_session.get(ProjectInvitation, invitation_id)
    if found is None or found.user_id != user_id:
        raise errors.invitation_not_found()
    # Організація, потім проєкт, як у розгляду заявки: паралельні прийняття й рішення
    # організації рахують місця по черзі. Організацію — спільним блокуванням, як у подання
    # заявки: зміни організації (блокування, ролі) чекають на запрошення
    organization_status = await db_session.scalar(
        select(Organization.status)
        .where(Organization.id == found.organization_id)
        .with_for_update(read=True)
    )
    project = await lock_project(db_session, found.project_id)
    if project is None:
        raise errors.invitation_not_found()
    invitation = await _lock_my_invitation(db_session, user_id, invitation_id)
    if organization_status != OrgStatusEnum.approved or not is_open(project):
        raise errors.project_not_open()

    membership = await get_user_membership(db_session, user_id, project.organization_id)
    if membership is not None and membership.role.grants(OrgPermissionEnum.review_requests):
        raise errors.organizer_cannot_apply()
    if await is_ignored(db_session, project.organization_id, user_id):
        raise errors.applicant_ignored()
    unmet = await check_applicant_requirements(db_session, project, user_id)
    if unmet == "adult_only":
        raise errors.project_adult_only()
    if unmet == "experience_level":
        raise errors.experience_level_too_low()

    # Блокування: скасування заявки волонтером не перетнеться з її схваленням тут
    active = await db_session.scalar(
        project_requests()
        .where(
            JoinRequest.user_id == user_id,
            JoinRequest.project_id == project.id,
            JoinRequest.status.in_(ACTIVE_STATUSES),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if active is not None and active.status == JoinRequestStatusEnum.accepted:
        raise errors.project_join_request_already_active()
    if await count_accepted(db_session, project.id) >= project.capacity:
        raise errors.project_full()

    now = datetime.now(UTC)
    join_request = active or JoinRequest(
        user_id=user_id,
        organization_id=project.organization_id,
        project_id=project.id,
        target=JoinRequestTargetEnum.project,
    )
    join_request.status = JoinRequestStatusEnum.accepted
    # Рішення організації — запрошення: схвалив той, хто запросив
    join_request.reviewed_by = invitation.invited_by
    join_request.reviewed_at = now
    db_session.add(join_request)
    invitation.status = InvitationStatusEnum.accepted
    invitation.responded_at = now
    try:
        # id заявки потрібен сповіщенню
        await db_session.flush()
        reviewer_ids = await db_session.scalars(
            permitted_member_ids(project.organization_id, OrgPermissionEnum.review_requests)
        )
        create_notifications(
            db_session,
            reviewer_ids,
            NotificationTypeEnum.project_invitation_accepted,
            "Запрошення прийнято",
            f"Волонтер прийняв запрошення на проєкт «{project.title}».",
            payload={
                "organization_id": project.organization_id,
                "project_id": project.id,
                "join_request_id": join_request.id,
            },
            audience_organization_id=project.organization_id,
        )
        await db_session.commit()
    except IntegrityError as error:
        # Паралельна заявка на цей проєкт встигла стати активною
        await db_session.rollback()
        if violated_constraint(error) == ACTIVE_PROJECT_REQUEST_INDEX:
            raise errors.project_join_request_already_active() from error
        raise

    # updated_at і created_at обчислює БД
    await db_session.refresh(invitation)
    await db_session.refresh(join_request)
    return invitation, join_request


async def decline_invitation(
    db_session: AsyncSession, user_id: int, invitation_id: int
) -> ProjectInvitation:
    """Волонтер відмовляється. Сповіщення немає: організація бачить статус у списку
    запрошень проєкту. Відмовитися можна, навіть коли проєкт уже не приймає учасників."""
    invitation = await _lock_my_invitation(db_session, user_id, invitation_id)
    invitation.status = InvitationStatusEnum.declined
    invitation.responded_at = datetime.now(UTC)
    await db_session.commit()
    await db_session.refresh(invitation)
    return invitation
