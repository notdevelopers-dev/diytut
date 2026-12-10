from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models import InvitationStatusEnum, OrganizationInvitation
from app.schemas.organizations import MemberUser
from app.schemas.users import MAX_BIGINT

# Пошта (до 320 символів за RFC) або нікнейм, з @ на початку чи без
InviteeLogin = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=320)
]


class InvitationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    login: InviteeLogin
    # Роль, яку запрошений отримає, прийнявши запрошення; без неї — базова «Учасник»
    role_id: Annotated[int | None, Field(gt=0, le=MAX_BIGINT)] = None


class InvitationAnswer(BaseModel):
    """Відповідь запрошеного; повернути запрошення на розгляд не можна."""

    model_config = ConfigDict(extra="forbid")

    status: Literal[InvitationStatusEnum.accepted, InvitationStatusEnum.declined]


class InvitationOrganization(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class InvitationRead(BaseModel):
    id: int
    organization: InvitationOrganization
    # Кого запрошено: без контактів, як і в складі організації
    user: MemberUser
    # Роль, яку запрошений отримає; null — базова «Учасник»
    role_id: int | None
    role_name: str | None
    status: InvitationStatusEnum
    created_at: datetime
    responded_at: datetime | None

    @classmethod
    def of(cls, invitation: OrganizationInvitation) -> InvitationRead:
        return cls(
            id=invitation.id,
            organization=InvitationOrganization.model_validate(invitation.organization),
            user=MemberUser.model_validate(invitation.user),
            role_id=invitation.role_id,
            role_name=invitation.role.name if invitation.role is not None else None,
            status=invitation.status,
            created_at=invitation.created_at,
            responded_at=invitation.responded_at,
        )


class InvitationPage(BaseModel):
    items: list[InvitationRead]
    total: int
