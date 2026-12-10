# Alembic і relationship("...") бачать лише імпортовані моделі: кожен новий файл моделей
# треба імпортувати тут
from app.models.admin_action import AdminAction, AdminActionEnum
from app.models.attendance import Attendance
from app.models.base import Base
from app.models.city import City
from app.models.experience import ExperienceLevelEnum
from app.models.feedback import Feedback, FeedbackTargetEnum
from app.models.ignored_user import OrganizationIgnoredUser
from app.models.invitation import InvitationStatusEnum, OrganizationInvitation
from app.models.join_request import JoinRequest, JoinRequestStatusEnum, JoinRequestTargetEnum
from app.models.login_event import LoginEvent, LoginMethodEnum
from app.models.notification import Notification, NotificationTypeEnum
from app.models.organization import (
    Organization,
    OrganizationMember,
    OrganizationRole,
    OrgAvatarEnum,
    OrgMemberRoleEnum,
    OrgPermissionEnum,
    OrgStatusEnum,
)
from app.models.organization_draft import OrganizationDraft
from app.models.project import Project, ProjectCategoryEnum, ProjectStatusEnum
from app.models.user import GenderEnum, RoleEnum, User

__all__ = [
    "AdminAction",
    "AdminActionEnum",
    "Attendance",
    "Base",
    "City",
    "ExperienceLevelEnum",
    "Feedback",
    "FeedbackTargetEnum",
    "GenderEnum",
    "InvitationStatusEnum",
    "JoinRequest",
    "JoinRequestStatusEnum",
    "JoinRequestTargetEnum",
    "LoginEvent",
    "LoginMethodEnum",
    "Notification",
    "NotificationTypeEnum",
    "OrgAvatarEnum",
    "OrgMemberRoleEnum",
    "OrgPermissionEnum",
    "OrgStatusEnum",
    "Organization",
    "OrganizationDraft",
    "OrganizationIgnoredUser",
    "OrganizationInvitation",
    "OrganizationMember",
    "OrganizationRole",
    "Project",
    "ProjectCategoryEnum",
    "ProjectStatusEnum",
    "RoleEnum",
    "User",
]
