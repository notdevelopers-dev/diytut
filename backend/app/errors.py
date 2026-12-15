from enum import StrEnum, unique
from typing import Any

from fastapi import HTTPException, status
from fastapi.encoders import jsonable_encoder
from pydantic_core import PydanticCustomError


@unique
class ErrorCode(StrEnum):
    """Машинні коди помилок API: поле `type` у `detail: [{type, loc, msg, ctx?}]`.

    За кодом фронтенд показує користувачеві текст українською. Англійський `msg` — для
    розробників, і фронтенд не повинен його розбирати: текст може змінитися, код — ні.
    Код — частина контракту з фронтендом: наявні коди не перейменовуються, а новий
    додається сюди. Стандартні коди валідації pydantic (`missing`, `string_too_long`…)
    тут не перелічено: їх фронтенд перекладає окремо.
    """

    # Вхід і реєстрація
    NOT_AUTHENTICATED = "not_authenticated"
    REGISTRATION_EXPIRED = "registration_expired"
    EMAIL_REQUIRED = "email_required"
    USER_NOT_FOUND = "user_not_found"
    USER_ALREADY_REGISTERED = "user_already_registered"
    NICKNAME_TAKEN = "nickname_taken"
    CITY_NOT_FOUND = "city_not_found"
    INVALID_PHONE = "invalid_phone"
    INVALID_PERSON_NAME = "invalid_person_name"
    INVALID_NICKNAME = "invalid_nickname"
    UNDER_MIN_AGE = "under_min_age"
    BIRTH_DATE_UNREALISTIC = "birth_date_unrealistic"
    PARENTAL_CONSENT_REQUIRED = "parental_consent_required"
    TERMS_CONSENT_REQUIRED = "terms_consent_required"
    PERSONAL_DATA_CONSENT_REQUIRED = "personal_data_consent_required"
    # Поле в PATCH можна пропустити, але не передати як null
    NULL_NOT_ALLOWED = "null_not_allowed"
    # Символ NUL (\x00) у тексті: Postgres його не приймає
    NUL_CHARACTER = "nul_character"

    # Організації
    NO_ORGANIZATION = "no_organization"
    NOT_ORGANIZATION_MEMBER = "not_organization_member"
    ORGANIZATION_NOT_FOUND = "organization_not_found"
    ORGANIZATION_DRAFT_NOT_FOUND = "organization_draft_not_found"
    TOO_MANY_ORGANIZATION_DRAFTS = "too_many_organization_drafts"
    TOO_MANY_ORGANIZATIONS = "too_many_organizations"
    TOO_MANY_PENDING_ORGANIZATIONS = "too_many_pending_organizations"
    EDRPOU_TAKEN = "edrpou_taken"
    INVALID_EMAIL = "invalid_email"
    INVALID_EDRPOU = "invalid_edrpou"
    INVALID_EDRPOU_CHECKSUM = "invalid_edrpou_checksum"
    INVALID_URL = "invalid_url"
    URL_SCHEME_NOT_ALLOWED = "url_scheme_not_allowed"
    NOT_ORGANIZATION_EDITOR = "not_organization_editor"
    NOT_ORGANIZATION_OWNER = "not_organization_owner"
    ORGANIZATION_BLOCKED = "organization_blocked"
    ORGANIZATION_NOT_APPROVED = "organization_not_approved"
    ORGANIZATION_NOT_REJECTED = "organization_not_rejected"
    ORGANIZATION_ALREADY_REVIEWED = "organization_already_reviewed"
    FIELD_LOCKED = "field_locked"

    # Адміністрування
    NOT_PLATFORM_ADMIN = "not_platform_admin"
    COMMENT_REQUIRED = "comment_required"
    ORGANIZATION_NOT_BLOCKABLE = "organization_not_blockable"
    ORGANIZATION_NOT_BLOCKED = "organization_not_blocked"
    PROJECT_HIDDEN = "project_hidden"
    PROJECT_NOT_HIDEABLE = "project_not_hideable"
    PROJECT_NOT_HIDDEN = "project_not_hidden"

    # Сповіщення й статистика
    NOTIFICATION_NOT_FOUND = "notification_not_found"
    INVALID_PERIOD = "invalid_period"
    PERIOD_TOO_LONG = "period_too_long"

    # Проєкти
    PROJECT_NOT_FOUND = "project_not_found"
    NOT_PROJECT_MANAGER = "not_project_manager"
    NOT_PROJECT_PUBLISHER = "not_project_publisher"
    NOT_PROJECT_EDITOR = "not_project_editor"
    NOT_PROJECT_CANCELLER = "not_project_canceller"
    NOT_PROJECT_COMPLETER = "not_project_completer"
    PROJECT_NOT_DRAFT = "project_not_draft"
    PROJECT_NOT_CANCELLABLE = "project_not_cancellable"
    PROJECT_NOT_COMPLETABLE = "project_not_completable"
    PROJECT_NOT_STARTED = "project_not_started"
    PROJECT_CANCELLED = "project_cancelled"
    PROJECT_NOT_EDITABLE = "project_not_editable"
    CAPACITY_BELOW_ACCEPTED = "capacity_below_accepted"
    PARTICIPANTS_MISS_REQUIREMENTS = "participants_miss_requirements"
    ENDS_BEFORE_START = "ends_before_start"
    STARTS_IN_PAST = "starts_in_past"
    DATE_OUT_OF_RANGE = "date_out_of_range"
    LOCATION_REQUIRED = "location_required"
    TOO_MANY_CATEGORIES = "too_many_categories"
    TOO_MANY_TAGS = "too_many_tags"
    TAG_EMPTY = "tag_empty"
    TAG_TOO_LONG = "tag_too_long"
    INVALID_TAG = "invalid_tag"
    TOO_MANY_UNAPPROVED_PROJECTS = "too_many_unapproved_projects"
    TOO_MANY_NEW_PROJECTS = "too_many_new_projects"

    # Фото проєкту
    FILE_TOO_LARGE = "file_too_large"
    IMAGE_TOO_LARGE = "image_too_large"
    IMAGE_TOO_SMALL = "image_too_small"
    UNSUPPORTED_IMAGE = "unsupported_image"
    PHOTO_REQUIRES_APPROVAL = "photo_requires_approval"
    STORAGE_FULL = "storage_full"

    # Заявки на вступ до організації
    ALREADY_ORGANIZATION_MEMBER = "already_organization_member"
    JOIN_REQUEST_ALREADY_PENDING = "join_request_already_pending"
    JOIN_REQUEST_NOT_FOUND = "join_request_not_found"
    NOT_JOIN_REQUEST_REVIEWER = "not_join_request_reviewer"
    JOIN_REQUEST_ALREADY_REVIEWED = "join_request_already_reviewed"
    JOIN_REQUEST_CANCELLED = "join_request_cancelled"
    CANNOT_REVIEW_OWN_REQUEST = "cannot_review_own_request"
    IGNORE_REQUIRES_REJECTION = "ignore_requires_rejection"
    ROLE_REQUIRES_ACCEPTANCE = "role_requires_acceptance"

    # Заявки на проєкт
    PROJECT_ALREADY_STARTED = "project_already_started"
    CANCEL_WINDOW_CLOSED = "cancel_window_closed"
    PROJECT_NOT_OPEN = "project_not_open"
    PROJECT_FULL = "project_full"
    ORGANIZER_CANNOT_APPLY = "organizer_cannot_apply"
    PROJECT_JOIN_REQUEST_ALREADY_ACTIVE = "project_join_request_already_active"
    REAPPLY_TOO_SOON = "reapply_too_soon"
    APPLICANT_IGNORED = "applicant_ignored"
    IGNORE_NOT_SUPPORTED = "ignore_not_supported"
    IGNORED_USER_NOT_FOUND = "ignored_user_not_found"
    PROJECT_ADULT_ONLY = "project_adult_only"
    EXPERIENCE_LEVEL_TOO_LOW = "experience_level_too_low"
    APPLICANT_NOT_ADULT = "applicant_not_adult"
    APPLICANT_LEVEL_TOO_LOW = "applicant_level_too_low"
    APPLICANT_ALREADY_MEMBER = "applicant_already_member"
    APPLICANT_TOO_MANY_ORGANIZATIONS = "applicant_too_many_organizations"

    # Підтвердження участі
    NOT_ATTENDANCE_MANAGER = "not_attendance_manager"
    PROJECT_NOT_FINISHED = "project_not_finished"
    PROJECT_CANCELLED_NO_ATTENDANCE = "project_cancelled_no_attendance"
    ATTENDANCE_NOT_FOUND = "attendance_not_found"
    NOT_ACCEPTED_PARTICIPANTS = "not_accepted_participants"
    ATTENDANCE_ALREADY_CONFIRMED = "attendance_already_confirmed"
    DUPLICATE_USERS = "duplicate_users"
    ATTENDANCE_ABOUT_SELF = "attendance_about_self"

    # Ролі й склад організації
    NOT_ROLE_MANAGER = "not_role_manager"
    PERMISSION_NOT_HELD = "permission_not_held"
    ROLE_ABOVE_ACTOR = "role_above_actor"
    OWNER_ROLE_IMMUTABLE = "owner_role_immutable"
    OWNER_MEMBERSHIP_IMMUTABLE = "owner_membership_immutable"
    BUILTIN_ROLE_NOT_DELETABLE = "builtin_role_not_deletable"
    ROLE_NOT_FOUND = "role_not_found"
    ROLE_NAME_TAKEN = "role_name_taken"
    TOO_MANY_ROLES = "too_many_roles"
    MEMBER_NOT_FOUND = "member_not_found"
    NOT_MEMBER_MANAGER = "not_member_manager"
    OWNER_CANNOT_BE_REMOVED = "owner_cannot_be_removed"
    OWNER_CANNOT_LEAVE = "owner_cannot_leave"
    ROLE_NOT_SUPPORTED = "role_not_supported"

    # Відгуки й картка волонтера
    NOT_PROJECT_FEEDBACK_AUTHOR = "not_project_feedback_author"
    NOT_VOLUNTEER_FEEDBACK_AUTHOR = "not_volunteer_feedback_author"
    FEEDBACK_ABOUT_SELF = "feedback_about_self"
    FEEDBACK_REQUIRES_HOURS = "feedback_requires_hours"
    FEEDBACK_ALREADY_EXISTS = "feedback_already_exists"
    ATTENDANCE_VOLUNTEER_DELETED = "attendance_volunteer_deleted"
    NOT_VOLUNTEER_FEEDBACK_VIEWER = "not_volunteer_feedback_viewer"
    NOT_VOLUNTEER_CARD_VIEWER = "not_volunteer_card_viewer"

    # Запрошення до організації
    INVITATIONS_REQUIRE_APPROVAL = "invitations_require_approval"
    INVITEE_NOT_FOUND = "invitee_not_found"
    INVITEE_ALREADY_MEMBER = "invitee_already_member"
    INVITEE_HAS_JOIN_REQUEST = "invitee_has_join_request"
    INVITATION_ALREADY_PENDING = "invitation_already_pending"
    INVITATION_NOT_FOUND = "invitation_not_found"
    INVITATION_ALREADY_ANSWERED = "invitation_already_answered"
    INVITATION_PENDING = "invitation_pending"

    # Передача власності
    OWNERSHIP_TRANSFER_TO_SELF = "ownership_transfer_to_self"


def api_error(
    status_code: int,
    code: ErrorCode,
    message: str,
    *,
    loc: list[str | int] | None = None,
    ctx: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
) -> HTTPException:
    """Помилка з кодом у тому ж форматі, що й помилки валідації FastAPI (422).

    `detail: [{type, loc, msg, ctx?}]`: loc порожній, якщо помилка не стосується окремого
    поля. ctx — значення для тексту помилки (ліміти, кількості), щоб фронтенд підставив їх
    у свій текст, а не розбирав msg.
    """
    error: dict[str, Any] = {"type": code.value, "loc": loc or [], "msg": message}
    if ctx:
        error["ctx"] = ctx
    return HTTPException(status_code, [error], headers=headers)


def field_error(
    status_code: int,
    field: str,
    code: ErrorCode,
    message: str,
    *,
    ctx: dict[str, Any] | None = None,
) -> HTTPException:
    """Помилка поля тіла запиту: `loc: ["body", field]`, як у помилок валідації FastAPI."""
    return api_error(status_code, code, message, loc=["body", field], ctx=ctx)


def invalid_value(code: ErrorCode, message: str, **ctx: Any) -> PydanticCustomError:
    """Помилка власного валідатора pydantic з кодом замість загального `value_error`.

    Піднімається через raise у валідаторах схем. У message {назва} підставляється з ctx,
    а сам ctx потрапляє у відповідь, як і в стандартних помилок pydantic.
    """
    return PydanticCustomError(code.value, message, ctx or None)


def not_authenticated() -> HTTPException:
    return api_error(status.HTTP_401_UNAUTHORIZED, ErrorCode.NOT_AUTHENTICATED, "Not authenticated")


def registration_expired() -> HTTPException:
    return api_error(
        status.HTTP_401_UNAUTHORIZED,
        ErrorCode.REGISTRATION_EXPIRED,
        "Registration expired, sign in with Google again",
    )


def dev_login_disabled() -> HTTPException:
    # Без коду, рядком: відповідь має не відрізнятися від 404 для неіснуючого шляху
    return HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")


def email_required() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "email",
        ErrorCode.EMAIL_REQUIRED,
        "Email is required",
    )


def user_not_found() -> HTTPException:
    return api_error(status.HTTP_404_NOT_FOUND, ErrorCode.USER_NOT_FOUND, "User not found")


def user_already_registered() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT, ErrorCode.USER_ALREADY_REGISTERED, "User is already registered"
    )


def nickname_taken() -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT, "nickname", ErrorCode.NICKNAME_TAKEN, "Nickname is already taken"
    )


def city_not_found() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT, "city_id", ErrorCode.CITY_NOT_FOUND, "City not found"
    )


def parental_consent_required() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "birth_date",
        ErrorCode.PARENTAL_CONSENT_REQUIRED,
        "Parental consent is required for users under 18",
    )


def no_organization() -> HTTPException:
    return api_error(
        status.HTTP_404_NOT_FOUND,
        ErrorCode.NO_ORGANIZATION,
        "User does not belong to an organization",
    )


def not_organization_member() -> HTTPException:
    # 404, а не 403: чужа організація для запиту не відрізняється від неіснуючої
    return api_error(
        status.HTTP_404_NOT_FOUND,
        ErrorCode.NOT_ORGANIZATION_MEMBER,
        "User does not belong to this organization",
    )


def edrpou_taken() -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT,
        "edrpou",
        ErrorCode.EDRPOU_TAKEN,
        "Organization with this EDRPOU code is already registered",
    )


def not_organization_editor() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_ORGANIZATION_EDITOR,
        "Only the owner or an admin can edit the organization",
    )


def organization_blocked() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN, ErrorCode.ORGANIZATION_BLOCKED, "Organization is blocked"
    )


def not_platform_admin() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN, ErrorCode.NOT_PLATFORM_ADMIN, "Administrator access required"
    )


def notification_not_found() -> HTTPException:
    return api_error(
        status.HTTP_404_NOT_FOUND, ErrorCode.NOTIFICATION_NOT_FOUND, "Notification not found"
    )


def notification_organization_not_allowed() -> HTTPException:
    # Стандартний код pydantic, як для зайвого параметра: фронтенд такого запиту не надсилає
    return HTTPException(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        [
            {
                "type": "extra_forbidden",
                "loc": ["query", "organization_id"],
                "msg": "organization_id is allowed only with audience=organization",
            }
        ],
    )


def organization_draft_not_found() -> HTTPException:
    """Чернетки немає або вона чужа: чужі чернетки не існують, як і для 404 організації."""
    return api_error(
        status.HTTP_404_NOT_FOUND,
        ErrorCode.ORGANIZATION_DRAFT_NOT_FOUND,
        "Organization draft not found",
    )


def too_many_organization_drafts(limit: int) -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.TOO_MANY_ORGANIZATION_DRAFTS,
        f"User cannot have more than {limit} organization drafts",
        ctx={"limit": limit},
    )


def organization_not_found() -> HTTPException:
    return api_error(
        status.HTTP_404_NOT_FOUND, ErrorCode.ORGANIZATION_NOT_FOUND, "Organization not found"
    )


def organization_already_reviewed() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.ORGANIZATION_ALREADY_REVIEWED,
        "Organization request has already been reviewed",
    )


def organization_field_locked(field: str) -> HTTPException:
    # Назву й ЄДРПОУ перевіряє адміністратор: після схвалення чи під час розгляду вони незмінні
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        field,
        ErrorCode.FIELD_LOCKED,
        "This field can be changed only after the organization was rejected",
    )


def not_organization_owner() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_ORGANIZATION_OWNER,
        "Only the organization owner can do this",
    )


def too_many_organizations(limit: int) -> HTTPException:
    # Створення організації, заявка на вступ чи прийняте запрошення понад ліміт членств
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.TOO_MANY_ORGANIZATIONS,
        f"User cannot belong to more than {limit} organizations",
        ctx={"limit": limit},
    )


def too_many_pending_organizations(limit: int) -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.TOO_MANY_PENDING_ORGANIZATIONS,
        f"User cannot have more than {limit} organizations pending review",
        ctx={"limit": limit},
    )


def organization_not_rejected() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.ORGANIZATION_NOT_REJECTED,
        "Only a rejected organization can be resubmitted or deleted",
    )


def invalid_period() -> HTTPException:
    return api_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        ErrorCode.INVALID_PERIOD,
        "date_from must not be later than date_to",
        loc=["query", "date_from"],
    )


def date_out_of_range(field: str, min_year: int, max_year: int) -> HTTPException:
    return api_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        ErrorCode.DATE_OUT_OF_RANGE,
        f"Date must be between {min_year} and {max_year}",
        loc=["query", field],
        ctx={"min_year": min_year, "max_year": max_year},
    )


def period_too_long(max_days: int) -> HTTPException:
    return api_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        ErrorCode.PERIOD_TOO_LONG,
        f"Period must not exceed {max_days} days",
        loc=["query", "date_from"],
        ctx={"max_days": max_days},
    )


def project_not_found() -> HTTPException:
    return api_error(status.HTTP_404_NOT_FOUND, ErrorCode.PROJECT_NOT_FOUND, "Project not found")


def membership_not_found(organization_id: int | None) -> HTTPException:
    """404 для профілю організації: користувач без організацій або не учасник названої."""
    return no_organization() if organization_id is None else not_organization_member()


def project_requires_organization() -> HTTPException:
    # 403, а не 404 як у no_organization(): дія заборонена, а не ресурс відсутній
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NO_ORGANIZATION,
        "User does not belong to an organization",
    )


def project_requires_membership() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_ORGANIZATION_MEMBER,
        "User does not belong to this organization",
    )


def not_project_manager() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_PROJECT_MANAGER,
        "Only organization owner or admin can create projects",
    )


def organization_not_approved() -> HTTPException:
    # Чернетку може зберегти й організація, що чекає на схвалення, а публікувати — лише схвалена
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.ORGANIZATION_NOT_APPROVED,
        "Only approved organizations can publish projects",
    )


def too_many_unapproved_projects(limit: int) -> HTTPException:
    # Чернеток організації до схвалення ніхто, крім неї, не бачить, тож їх обмежено
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.TOO_MANY_UNAPPROVED_PROJECTS,
        f"Organization cannot have more than {limit} projects before approval",
        ctx={"limit": limit},
    )


def too_many_new_projects(limit: int, hours: int) -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.TOO_MANY_NEW_PROJECTS,
        f"Organization cannot create more than {limit} projects in {hours} hours",
        ctx={"limit": limit, "hours": hours},
    )


def not_project_publisher() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_PROJECT_PUBLISHER,
        "Only organization owner or admin can publish projects",
    )


def project_not_draft() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_NOT_DRAFT,
        "Only a draft project can be published",
    )


def not_project_editor() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_PROJECT_EDITOR,
        "Only organization owner or admin can edit projects",
    )


def not_project_canceller() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_PROJECT_CANCELLER,
        "Only organization owner or admin can cancel projects",
    )


def not_project_completer() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_PROJECT_COMPLETER,
        "Only organization owner or admin can complete projects",
    )


def project_not_cancellable() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_NOT_CANCELLABLE,
        "Only a published project that has not finished can be cancelled",
    )


def project_not_completable() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_NOT_COMPLETABLE,
        "Only a published project that has not finished can be completed",
    )


def project_not_started() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_NOT_STARTED,
        "Project can be completed only after it has started",
    )


def project_cancelled() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT, ErrorCode.PROJECT_CANCELLED, "Project has been cancelled"
    )


def project_not_editable() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_NOT_EDITABLE,
        "Completed or cancelled project cannot be edited",
    )


# Помилки завантажених файлів — у форматі помилки поля file, як і решта помилок форм
def file_too_large(max_bytes: int) -> HTTPException:
    max_mb = max_bytes // (1024 * 1024)
    return field_error(
        status.HTTP_413_CONTENT_TOO_LARGE,
        "file",
        ErrorCode.FILE_TOO_LARGE,
        f"File must be at most {max_mb} MB",
        ctx={"max_mb": max_mb},
    )


def image_too_large(max_pixels: int) -> HTTPException:
    max_megapixels = max_pixels // 1_000_000
    return field_error(
        status.HTTP_413_CONTENT_TOO_LARGE,
        "file",
        ErrorCode.IMAGE_TOO_LARGE,
        f"Image must be at most {max_megapixels} megapixels",
        ctx={"max_megapixels": max_megapixels},
    )


def image_too_small(min_width: int, min_height: int) -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "file",
        ErrorCode.IMAGE_TOO_SMALL,
        f"Image must be at least {min_width}×{min_height} px",
        ctx={"min_width": min_width, "min_height": min_height},
    )


def photo_requires_approval() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.PHOTO_REQUIRES_APPROVAL,
        "Only approved organizations can upload project photos",
    )


def storage_full() -> HTTPException:
    return api_error(
        status.HTTP_507_INSUFFICIENT_STORAGE,
        ErrorCode.STORAGE_FULL,
        "Not enough storage space for new photos",
    )


def unsupported_image() -> HTTPException:
    return field_error(
        status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        "file",
        ErrorCode.UNSUPPORTED_IMAGE,
        "File must be a JPEG, PNG or WebP image",
    )


def project_hidden() -> HTTPException:
    # Прихований адміністратором проєкт заморожено: організація не змінює його, не розглядає
    # заявок і не нараховує годин, доки його не повернуть (задача 510)
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_HIDDEN,
        "Project is hidden by a platform administrator",
    )


def project_not_hideable() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_NOT_HIDEABLE,
        "Only a published project can be hidden",
    )


def project_not_hidden() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT, ErrorCode.PROJECT_NOT_HIDDEN, "Project is not hidden"
    )


def organization_not_blockable() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.ORGANIZATION_NOT_BLOCKABLE,
        "Only an approved organization can be blocked",
    )


def organization_not_blocked() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT, ErrorCode.ORGANIZATION_NOT_BLOCKED, "Organization is not blocked"
    )


def capacity_below_accepted(accepted: int) -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "capacity",
        ErrorCode.CAPACITY_BELOW_ACCEPTED,
        f"Capacity cannot be lower than the number of accepted participants ({accepted})",
        ctx={"accepted": accepted},
    )


def fields_incomplete(validation_errors: list[dict[str, Any]]) -> HTTPException:
    """422 з помилками полів, яких бракує або які суперечать одне одному, коли сервіс
    перевіряє збережене, а не тіло запиту: публікація чернетки проєкту, подача чернетки
    організації. Також для повної перевірки проєкту під час створення й редагування.

    validation_errors — `ValidationError.errors()` з include_context і без input. Формат —
    як у помилок валідації тіла запиту FastAPI (loc починається з "body"), хоча тіла
    запиту може й не бути: форми на фронтенді розбирають такі помилки так само, як помилки
    тіла, і показують їх біля полів.
    """
    detail = []
    for error in validation_errors:
        item: dict[str, Any] = {
            "type": error["type"],
            "loc": ["body", *error["loc"]],
            "msg": error["msg"],
        }
        if error.get("ctx"):
            # Ліміти стандартних перевірок pydantic бувають датами чи Decimal
            item["ctx"] = jsonable_encoder(error["ctx"])
        detail.append(item)
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail)


def already_organization_member() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.ALREADY_ORGANIZATION_MEMBER,
        "User is already a member of this organization",
    )


def join_request_already_pending() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.JOIN_REQUEST_ALREADY_PENDING,
        "Join request to this organization is already pending",
    )


def join_request_not_found() -> HTTPException:
    return api_error(
        status.HTTP_404_NOT_FOUND, ErrorCode.JOIN_REQUEST_NOT_FOUND, "Join request not found"
    )


def not_join_request_reviewer() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_JOIN_REQUEST_REVIEWER,
        "Only the owner or an admin can manage join requests",
    )


def join_request_already_reviewed() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.JOIN_REQUEST_ALREADY_REVIEWED,
        "Join request has already been reviewed",
    )


def cannot_review_own_request() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.CANNOT_REVIEW_OWN_REQUEST,
        "You cannot review your own join request",
    )


def attendance_about_self() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.ATTENDANCE_ABOUT_SELF,
        "You cannot confirm or correct your own hours",
    )


def join_request_cancelled() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.JOIN_REQUEST_CANCELLED,
        "Join request was cancelled by the volunteer",
    )


def project_already_started() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT, ErrorCode.PROJECT_ALREADY_STARTED, "Project has already started"
    )


def participation_cancel_closed() -> HTTPException:
    """Схвалену заявку вже не скасувати: до початку події менше години (issue #58)."""
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.CANCEL_WINDOW_CLOSED,
        "Accepted participation can no longer be cancelled less than 1 hour before the start",
    )


def project_not_open() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT, ErrorCode.PROJECT_NOT_OPEN, "Project is not open for applications"
    )


def project_full() -> HTTPException:
    return api_error(status.HTTP_409_CONFLICT, ErrorCode.PROJECT_FULL, "Project has no free places")


def organizer_cannot_apply() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.ORGANIZER_CANNOT_APPLY,
        "Organization owner or admin cannot apply to its own project",
    )


def project_join_request_already_active() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_JOIN_REQUEST_ALREADY_ACTIVE,
        "Join request to this project is already pending or accepted",
    )


def reapply_too_soon(retry_after: int) -> HTTPException:
    return api_error(
        status.HTTP_429_TOO_MANY_REQUESTS,
        ErrorCode.REAPPLY_TOO_SOON,
        "Join request to this project was rejected recently, try again later",
        ctx={"retry_after": retry_after},
        headers={"Retry-After": str(retry_after)},
    )


def applicant_ignored() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.APPLICANT_IGNORED,
        "Organization does not accept join requests from this user",
    )


def ignore_requires_project_request() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "ignore",
        ErrorCode.IGNORE_NOT_SUPPORTED,
        "Only volunteers who applied to a project can be ignored",
    )


def ignored_user_not_found() -> HTTPException:
    return api_error(
        status.HTTP_404_NOT_FOUND, ErrorCode.IGNORED_USER_NOT_FOUND, "Ignored user not found"
    )


def project_adult_only() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN, ErrorCode.PROJECT_ADULT_ONLY, "Project is for adults only"
    )


def experience_level_too_low() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.EXPERIENCE_LEVEL_TOO_LOW,
        "Experience level is too low for this project",
    )


def applicant_not_adult() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.APPLICANT_NOT_ADULT,
        "Volunteer will be under 18 on the day the project starts",
    )


def applicant_level_too_low() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.APPLICANT_LEVEL_TOO_LOW,
        "Volunteer's experience level is too low for this project",
    )


def participants_miss_requirements(count: int) -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PARTICIPANTS_MISS_REQUIREMENTS,
        f"Accepted participants would not meet the new requirements ({count})",
        ctx={"count": count},
    )


def applicant_already_member() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.APPLICANT_ALREADY_MEMBER,
        "Volunteer is already a member of this organization",
    )


def applicant_too_many_organizations(limit: int) -> HTTPException:
    # Розгляд заявки на вступ: волонтер уже в стількох організаціях, тож прийняти не можна,
    # лише відхилити
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.APPLICANT_TOO_MANY_ORGANIZATIONS,
        f"Volunteer already belongs to {limit} organizations",
        ctx={"limit": limit},
    )


def not_attendance_manager() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_ATTENDANCE_MANAGER,
        "Only organization owner or admin can confirm attendance",
    )


def project_not_finished() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_NOT_FINISHED,
        "Attendance can be confirmed only after the project has finished",
    )


def project_cancelled_no_attendance() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.PROJECT_CANCELLED_NO_ATTENDANCE,
        "Attendance cannot be confirmed for a cancelled project",
    )


def attendance_not_found() -> HTTPException:
    return api_error(
        status.HTTP_404_NOT_FOUND, ErrorCode.ATTENDANCE_NOT_FOUND, "Attendance not found"
    )


def not_accepted_participants(user_ids: list[int]) -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "entries",
        ErrorCode.NOT_ACCEPTED_PARTICIPANTS,
        f"Users without an accepted application to this project: {user_ids}",
        ctx={"user_ids": user_ids},
    )


def attendance_already_confirmed(user_ids: list[int]) -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT,
        "entries",
        ErrorCode.ATTENDANCE_ALREADY_CONFIRMED,
        f"Attendance is already confirmed for users: {user_ids}",
        ctx={"user_ids": user_ids},
    )


# Ролі й права в організації (задача 508)


def not_role_manager() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_ROLE_MANAGER,
        "You do not have permission to manage roles in this organization",
    )


def permission_not_held() -> HTTPException:
    # Інакше учасник із правом призначати ролі видав би собі чи іншим будь-яке право
    return field_error(
        status.HTTP_403_FORBIDDEN,
        "permissions",
        ErrorCode.PERMISSION_NOT_HELD,
        "You cannot grant permissions you do not have",
    )


def role_above_actor() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.ROLE_ABOVE_ACTOR,
        "You cannot manage a role with permissions you do not have",
    )


def owner_role_immutable() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.OWNER_ROLE_IMMUTABLE,
        "The owner role cannot be changed, assigned or deleted",
    )


def owner_membership_immutable() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.OWNER_MEMBERSHIP_IMMUTABLE,
        "The owner's role cannot be changed",
    )


def builtin_role_not_deletable() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.BUILTIN_ROLE_NOT_DELETABLE,
        "Built-in roles cannot be deleted",
    )


def role_not_found() -> HTTPException:
    return api_error(status.HTTP_404_NOT_FOUND, ErrorCode.ROLE_NOT_FOUND, "Role not found")


def unknown_role() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "role_id",
        ErrorCode.ROLE_NOT_FOUND,
        "Role not found in this organization",
    )


def role_name_taken() -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT,
        "name",
        ErrorCode.ROLE_NAME_TAKEN,
        "Organization already has a role with this name",
    )


def too_many_roles(limit: int) -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.TOO_MANY_ROLES,
        f"Organization cannot have more than {limit} custom roles",
        ctx={"limit": limit},
    )


def member_not_found() -> HTTPException:
    return api_error(status.HTTP_404_NOT_FOUND, ErrorCode.MEMBER_NOT_FOUND, "Member not found")


# Склад організації (задача 505)


def not_member_manager() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_MEMBER_MANAGER,
        "You do not have permission to manage members of this organization",
    )


def owner_cannot_be_removed() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.OWNER_CANNOT_BE_REMOVED,
        "The owner cannot be removed from the organization",
    )


def owner_cannot_leave() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.OWNER_CANNOT_LEAVE,
        "The owner cannot leave the organization",
    )


def role_requires_organization_request() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "role_id",
        ErrorCode.ROLE_NOT_SUPPORTED,
        "A role can be chosen only when accepting a request to join the organization",
    )


def not_project_feedback_author() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_PROJECT_FEEDBACK_AUTHOR,
        "Only the participating volunteer can leave feedback about the project",
    )


def not_volunteer_feedback_author() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_VOLUNTEER_FEEDBACK_AUTHOR,
        "You do not have permission to leave feedback about volunteers of this organization",
    )


def feedback_about_self() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.FEEDBACK_ABOUT_SELF,
        "You cannot leave feedback about yourself",
    )


def feedback_requires_hours() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.FEEDBACK_REQUIRES_HOURS,
        "Feedback can only be left when credited hours are greater than 0",
    )


def feedback_already_exists() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.FEEDBACK_ALREADY_EXISTS,
        "Feedback for this side has already been submitted",
    )


def attendance_volunteer_deleted() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.ATTENDANCE_VOLUNTEER_DELETED,
        "Cannot leave feedback for a deleted user",
    )


def not_volunteer_feedback_viewer() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_VOLUNTEER_FEEDBACK_VIEWER,
        "You do not have permission to view feedback about this volunteer",
    )


def not_volunteer_card_viewer() -> HTTPException:
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.NOT_VOLUNTEER_CARD_VIEWER,
        "You do not have permission to view this volunteer",
    )


# Запрошення до організації


def invitations_require_approval() -> HTTPException:
    # Поки організацію не схвалено, вона невидима для волонтерів, і вступити до неї не можна
    return api_error(
        status.HTTP_403_FORBIDDEN,
        ErrorCode.INVITATIONS_REQUIRE_APPROVAL,
        "Only approved organizations can invite members",
    )


def invitee_not_found() -> HTTPException:
    return field_error(
        status.HTTP_404_NOT_FOUND,
        "login",
        ErrorCode.INVITEE_NOT_FOUND,
        "No registered user with this email or nickname",
    )


def invitee_already_member() -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT,
        "login",
        ErrorCode.INVITEE_ALREADY_MEMBER,
        "User is already a member of this organization",
    )


def invitee_has_join_request() -> HTTPException:
    # Заявку на вступ розглядають, а не дублюють запрошенням
    return field_error(
        status.HTTP_409_CONFLICT,
        "login",
        ErrorCode.INVITEE_HAS_JOIN_REQUEST,
        "User has a pending request to join this organization",
    )


def invitation_already_pending() -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT,
        "login",
        ErrorCode.INVITATION_ALREADY_PENDING,
        "User already has a pending invitation to this organization",
    )


def invitation_not_found() -> HTTPException:
    return api_error(
        status.HTTP_404_NOT_FOUND, ErrorCode.INVITATION_NOT_FOUND, "Invitation not found"
    )


def invitation_already_answered() -> HTTPException:
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.INVITATION_ALREADY_ANSWERED,
        "Invitation has already been answered or revoked",
    )


def invitation_pending() -> HTTPException:
    # Замість заявки на вступ досить прийняти запрошення
    return api_error(
        status.HTTP_409_CONFLICT,
        ErrorCode.INVITATION_PENDING,
        "You already have a pending invitation to this organization",
    )


def ownership_transfer_to_self() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "user_id",
        ErrorCode.OWNERSHIP_TRANSFER_TO_SELF,
        "You already own this organization",
    )
