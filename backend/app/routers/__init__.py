from fastapi import APIRouter

from app.config import settings
from app.routers import (
    admin,
    attendances,
    auth,
    categories,
    cities,
    dev_auth,
    health,
    join_requests,
    notifications,
    organization_drafts,
    organization_invitations,
    organization_members,
    organization_roles,
    organizations,
    projects,
    stats,
    users,
)

api_router = APIRouter(prefix="/api")
api_router.include_router(health.router, tags=["service"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
# Лише для локальної розробки; без DEV_LOGIN ендпоінти відповідають 404 і не видні в /api/docs
api_router.include_router(
    dev_auth.router, prefix="/auth/dev", tags=["auth"], include_in_schema=settings.dev_login
)
api_router.include_router(cities.router, prefix="/cities", tags=["cities"])
api_router.include_router(categories.router, prefix="/categories", tags=["projects"])
# Раніше за organizations: інакше /organizations/drafts перехопив би /organizations/{id}
api_router.include_router(
    organization_drafts.router, prefix="/organizations/drafts", tags=["organizations"]
)
api_router.include_router(organizations.router, prefix="/organizations", tags=["organizations"])
api_router.include_router(
    organization_roles.router, prefix="/organizations", tags=["organizations"]
)
api_router.include_router(
    organization_members.router, prefix="/organizations", tags=["organizations"]
)
api_router.include_router(
    organization_invitations.router, prefix="/organizations", tags=["invitations"]
)
api_router.include_router(
    organization_invitations.answers_router, prefix="/invitations", tags=["invitations"]
)
api_router.include_router(join_requests.router, prefix="/join-requests", tags=["join-requests"])
api_router.include_router(projects.router, prefix="/projects", tags=["projects"])
api_router.include_router(attendances.router, prefix="/attendances", tags=["attendances"])
api_router.include_router(users.router, prefix="/users", tags=["users"])
api_router.include_router(notifications.router, prefix="/notifications", tags=["notifications"])
api_router.include_router(admin.router, prefix="/admin", tags=["admin"])
api_router.include_router(stats.router, prefix="/stats", tags=["stats"])
