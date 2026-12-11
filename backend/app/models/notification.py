import enum
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Text, desc, false
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func, text

from app.models.base import Base


class NotificationTypeEnum(enum.StrEnum):
    """Події, про які сповіщаємо: рішення, зміни статусів і нарахування (критерій MVP №9).

    Це enum у БД: новий тип потребує міграції.
    """

    # Типи join_request_* спільні для заявок на вступ до організації (JoinRequest.target =
    # organization) і на участь у проєкті (target = project): заявку на проєкт видно з
    # project_id у payload.
    # Учасникам організації з правом review_requests: волонтер подав заявку на вступ чи
    # на проєкт (R-23)
    join_request_received = enum.auto()
    # Учасникам організації з правом review_requests: волонтер скасував заявку на проєкт
    # до початку події (R-23)
    join_request_cancelled = enum.auto()
    # Волонтеру: організація розглянула його заявку на вступ чи на проєкт (R-24)
    join_request_accepted = enum.auto()
    join_request_rejected = enum.auto()
    # Учасникам зі схваленою заявкою: проєкт скасовано
    project_cancelled = enum.auto()
    # Організація змінила опублікований проєкт (рішення 18.11): дату чи час — схваленим і тим,
    # чия заявка на розгляді; місце чи кількість годин — лише схваленим. Що саме, видно з тексту
    project_updated = enum.auto()
    # Волонтеру: організатор підтвердив участь і нарахував години, зокрема 0 (R-25, R-26)
    hours_credited = enum.auto()
    # Волонтеру: сума підтверджених годин перейшла на новий рівень досвіду (R-27)
    level_up = enum.auto()
    # Учаснику організації: йому призначили іншу роль або його роль видалили (задачі 505, 508)
    member_role_changed = enum.auto()
    # Колишньому учаснику: організація видалила його зі складу (задача 505)
    member_removed = enum.auto()
    # Волонтеру: після нарахування годин можна залишити відгук про проєкт (R-28)
    review_available = enum.auto()
    # Учасникам організації з правом leave_reviews: можна залишити відгук про волонтерів
    # (R-28). Окремий тип, бо веде в кабінет організації, а не на сторінку проєкту (задача 507)
    volunteer_review_available = enum.auto()
    # Творцю організації: адміністратор платформи розглянув її за ЄДРПОУ (R-10);
    # причина відхилення — у message
    organization_approved = enum.auto()
    organization_rejected = enum.auto()
    # Адміністраторам платформи: нова заявка на створення організації чи повторна подача
    # після відхилення (задача 509)
    organization_submitted = enum.auto()
    organization_resubmitted = enum.auto()
    # Власнику організації: адміністратор платформи заблокував чи розблокував її (задача 510);
    # причина — у message
    organization_blocked = enum.auto()
    organization_unblocked = enum.auto()
    # Учасникам організації з правом manage_projects: адміністратор платформи приховав
    # проєкт чи повернув його (задача 510); причина — у message
    project_hidden = enum.auto()
    project_unhidden = enum.auto()
    # Учасникам організації з правом manage_projects і волонтерам із заявками чи участю:
    # адміністратор платформи видалив проєкт разом із заявками, участю й відгуками (задача 510)
    project_deleted = enum.auto()
    # Учасникам організації з правом manage_projects: адміністратор платформи видалив
    # обкладинку проєкту (R-13), наприклад за скаргою; причина — у message
    project_photo_removed = enum.auto()
    # Користувачу: організація запросила його до себе (особисте)
    organization_invitation_received = enum.auto()
    # Тому, хто запросив: запрошений прийняв чи відхилив запрошення (у кабінет організації)
    organization_invitation_accepted = enum.auto()
    organization_invitation_declined = enum.auto()


class Notification(Base):
    """Сповіщення в застосунку для одного користувача."""

    __tablename__ = "notifications"
    __table_args__ = (
        # Лічильник непрочитаних за кабінетами (GROUP BY audience_organization_id без читання
        # рядків таблиці) і фільтри за кабінетом; окремий індекс на user_id не потрібен, бо
        # його покриває перший стовпець цього. Ім'я задане явно: конвенція бере лише перший
        # стовпець і дала б оманливе ix_notifications_user_id
        Index(
            "ix_notifications_user_unread_audience",
            "user_id",
            "is_read",
            "audience_organization_id",
        ),
        # Список сповіщень користувача, нові першими
        Index("ix_notifications_user_created_id", "user_id", desc("created_at"), desc("id")),
        CheckConstraint("jsonb_typeof(payload) = 'object'", name="payload_is_object"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    # Сповіщення без адресата нікому не потрібні
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    # Для якого кабінету сповіщення: NULL — особисте (профіль волонтера, зокрема адміністратора
    # платформи), id — кабінет цієї організації, куди адресат має доступ як її учасник. Тип
    # цього не визначає: project_deleted отримують і організація, і волонтери. Фронтенд
    # фільтрує за цим полем, а не за списком типів (README, «Кому адресоване сповіщення»)
    audience_organization_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("organizations.id", ondelete="CASCADE")
    )
    type: Mapped[NotificationTypeEnum]
    title: Mapped[str] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text)
    is_read: Mapped[bool] = mapped_column(default=False, server_default=false())
    # id пов'язаних об'єктів (organization_id, project_id, join_request_id) і причина рішення
    # адміністратора (reason): з type за ними фронтенд будує шлях (задача 507). Ключі без
    # значення не зберігаються. Склад для кожного типу — у README, розділ «Сповіщення»
    payload: Mapped[dict[str, Any]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User")
