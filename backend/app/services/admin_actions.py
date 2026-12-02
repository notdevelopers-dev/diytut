"""Журнал дій адміністратора платформи: хто, що, коли й чому (задача 510)."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.models import AdminAction, AdminActionEnum, Organization, Project


def log_organization_action(
    db_session: AsyncSession,
    admin_id: int,
    action: AdminActionEnum,
    organization: Organization,
    reason: str | None,
) -> None:
    """Додає запис у сесію; зберігає його commit того, хто викликав, разом із самою дією."""
    db_session.add(
        AdminAction(
            admin_id=admin_id,
            action=action,
            organization_id=organization.id,
            object_name=organization.name,
            reason=reason,
        )
    )


def log_project_action(
    db_session: AsyncSession,
    admin_id: int,
    action: AdminActionEnum,
    project: Project,
    reason: str | None,
) -> None:
    """Як log_organization_action; запис лишається й після видалення проєкту."""
    db_session.add(
        AdminAction(
            admin_id=admin_id,
            action=action,
            organization_id=project.organization_id,
            project_id=project.id,
            object_name=project.title,
            reason=reason,
        )
    )


async def list_admin_actions(
    db_session: AsyncSession, *, organization_id: int | None, limit: int, offset: int
) -> tuple[list[AdminAction], int]:
    """Журнал, свіжіші першими; з organization_id — лише дії щодо цієї організації та її
    проєктів, наприклад для картки організації в адмінці."""
    filters = []
    if organization_id is not None:
        filters.append(AdminAction.organization_id == organization_id)
    total = await db_session.scalar(select(func.count()).select_from(AdminAction).where(*filters))
    actions = await db_session.scalars(
        select(AdminAction)
        .options(joinedload(AdminAction.admin))
        .where(*filters)
        .order_by(AdminAction.created_at.desc(), AdminAction.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list(actions), total or 0
