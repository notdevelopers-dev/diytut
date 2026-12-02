import enum
from datetime import UTC, datetime, timedelta

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Text, desc, text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.models.base import Base


class JoinRequestStatusEnum(enum.StrEnum):
    pending = enum.auto()
    accepted = enum.auto()
    rejected = enum.auto()
    # Волонтер відкликав заявку на проєкт до початку події (R-23)
    cancelled = enum.auto()


class JoinRequestTargetEnum(enum.StrEnum):
    organization = enum.auto()
    project = enum.auto()


# Схвалену заявку на проєкт можна скасувати не пізніше, ніж за стільки до початку події
# (issue #58): організатор має час знайти заміну. Заявку на розгляді — до самого початку
ACCEPTED_CANCEL_LEAD = timedelta(hours=1)


class JoinRequest(Base):
    """Заявка користувача на вступ до організації або участь у її проєкті."""

    __tablename__ = "join_requests"
    __table_args__ = (
        # project_id заповнений рівно тоді, коли заявка подана на проєкт
        CheckConstraint(
            "(target = 'project') = (project_id IS NOT NULL)",
            name="project_matches_target",
        ),
        # Лише одна заявка в очікуванні від користувача до організації; після розгляду
        # можна подати нову, тож обмеження часткове
        Index(
            "uq_join_requests_pending_user_organization",
            "user_id",
            "organization_id",
            unique=True,
            postgresql_where=text("status = 'pending' AND target = 'organization'"),
        ),
        # На проєкт — одна активна заявка (в очікуванні чи схвалена), щоб волонтер не зайняв
        # кілька місць; заявки на різні проєкти однієї організації не конфліктують
        Index(
            "uq_join_requests_active_user_project",
            "user_id",
            "project_id",
            unique=True,
            postgresql_where=text("status IN ('pending', 'accepted') AND target = 'project'"),
        ),
        # Список власних заявок волонтера на проєкти (нові першими)
        Index(
            "ix_join_requests_user_project_created",
            "user_id",
            desc("created_at"),
            desc("id"),
            postgresql_where=text("target = 'project'"),
        ),
        # Черга заявок на проєкт (давніші першими) і підрахунок схвалених
        Index(
            "ix_join_requests_project_status_created",
            "project_id",
            "status",
            "created_at",
            "id",
            postgresql_where=text("target = 'project'"),
        ),
        # Черга заявок на вступ до організації (давніші першими)
        Index(
            "ix_join_requests_org_pending_created",
            "organization_id",
            "created_at",
            "id",
            postgresql_where=text("status = 'pending' AND target = 'organization'"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), index=True)
    target: Mapped[JoinRequestTargetEnum] = mapped_column(
        default=JoinRequestTargetEnum.organization
    )
    # Для заявки на проєкт — організація цього проєкту, щоб усі заявки організації
    # вибиралися одним запитом
    organization_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("organizations.id"), index=True
    )
    project_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("projects.id"), index=True
    )
    message: Mapped[str | None] = mapped_column(Text)
    status: Mapped[JoinRequestStatusEnum] = mapped_column(default=JoinRequestStatusEnum.pending)

    reviewed_by: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    user = relationship("User", foreign_keys=[user_id])
    reviewer = relationship("User", foreign_keys=[reviewed_by])
    organization = relationship("Organization")
    project = relationship("Project")

    @property
    def cancel_deadline(self) -> datetime | None:
        """До якого часу волонтер може скасувати схвалену заявку на проєкт; інакше None.

        Для заявки на розгляді це був би час початку події, а його точно бачать лише
        підтверджені учасники (R-22), тож його тут немає: що її ще можна скасувати, каже
        can_cancel. Проєкт має бути завантажений разом із заявкою.
        """
        if self.project_id is None or self.status != JoinRequestStatusEnum.accepted:
            return None
        return self.project.starts_at - ACCEPTED_CANCEL_LEAD

    @property
    def can_cancel(self) -> bool:
        """Чи може волонтер скасувати заявку на проєкт зараз (R-23, issue #58)."""
        if self.project_id is None:
            return False
        if self.status == JoinRequestStatusEnum.pending:
            return datetime.now(UTC) < self.project.starts_at
        deadline = self.cancel_deadline
        return deadline is not None and datetime.now(UTC) < deadline
