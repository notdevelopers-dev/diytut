from typing import Any

from fastapi import HTTPException, status


def field_error(status_code: int, field: str, error_type: str, message: str) -> HTTPException:
    """Помилка поля в тому ж форматі, що й помилки валідації FastAPI (422)."""
    return HTTPException(
        status_code, [{"type": error_type, "loc": ["body", field], "msg": message}]
    )


def not_authenticated() -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")


def registration_expired() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED, "Registration expired, sign in with Google again"
    )


def dev_login_disabled() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")


def email_required() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT, "email", "email_required", "Email is required"
    )


def user_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "User not found")


def user_already_registered() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "User is already registered")


def nickname_taken() -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT, "nickname", "nickname_taken", "Nickname is already taken"
    )


def city_not_found() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT, "city_id", "city_not_found", "City not found"
    )


def parental_consent_required() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "birth_date",
        "parental_consent_required",
        "Parental consent is required for users under 18",
    )


def no_organization() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "User does not belong to an organization")


def not_organization_member() -> HTTPException:
    # 404, а не 403: чужа організація для запиту не відрізняється від неіснуючої
    return HTTPException(status.HTTP_404_NOT_FOUND, "User does not belong to this organization")


def edrpou_taken() -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT,
        "edrpou",
        "edrpou_taken",
        "Organization with this EDRPOU code is already registered",
    )


def not_organization_editor() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only the owner or an admin can edit the organization"
    )


def organization_blocked() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "Organization is blocked")


def not_platform_admin() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "Administrator access required")


def notification_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Notification not found")


def notification_organization_not_allowed() -> HTTPException:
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


def organization_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Organization not found")


def organization_already_reviewed() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Organization request has already been reviewed")


def organization_field_locked(field: str) -> HTTPException:
    # Назву й ЄДРПОУ перевіряє адміністратор: після схвалення чи під час розгляду вони незмінні
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        field,
        "field_locked",
        "This field can be changed only after the organization was rejected",
    )


def not_organization_owner() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only the organization owner can resubmit it for review"
    )


def organization_not_rejected() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Only a rejected organization can be resubmitted for review"
    )


def invalid_period(message: str) -> HTTPException:
    return HTTPException(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        [{"type": "invalid_period", "loc": ["query", "date_from"], "msg": message}],
    )


def project_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")


def membership_not_found(organization_id: int | None) -> HTTPException:
    """404 для профілю організації: користувач без організацій або не учасник названої."""
    return no_organization() if organization_id is None else not_organization_member()


def project_requires_organization() -> HTTPException:
    # 403, а не 404 як у no_organization(): дія заборонена, а не ресурс відсутній
    return HTTPException(status.HTTP_403_FORBIDDEN, "User does not belong to an organization")


def project_requires_membership() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "User does not belong to this organization")


def not_project_manager() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only organization owner or admin can create projects"
    )


def organization_not_approved() -> HTTPException:
    # Чернетку може зберегти й організація, що чекає на схвалення, а публікувати — лише схвалена
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only approved organizations can publish projects"
    )


def not_project_publisher() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only organization owner or admin can publish projects"
    )


def project_not_draft() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Only a draft project can be published")


def not_project_editor() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only organization owner or admin can edit projects"
    )


def not_project_canceller() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only organization owner or admin can cancel projects"
    )


def not_project_completer() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only organization owner or admin can complete projects"
    )


def project_not_cancellable() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Only a published project that has not finished can be cancelled"
    )


def project_not_completable() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Only a published project that has not finished can be completed"
    )


def project_not_started() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Project can be completed only after it has started"
    )


def project_cancelled() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Project has been cancelled")


def project_not_editable() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Completed or cancelled project cannot be edited"
    )


# Помилки завантажених файлів — у форматі помилки поля file, як і решта помилок форм
def file_too_large(max_bytes: int) -> HTTPException:
    return field_error(
        status.HTTP_413_CONTENT_TOO_LARGE,
        "file",
        "file_too_large",
        f"File must be at most {max_bytes // (1024 * 1024)} MB",
    )


def image_too_large(max_pixels: int) -> HTTPException:
    return field_error(
        status.HTTP_413_CONTENT_TOO_LARGE,
        "file",
        "image_too_large",
        f"Image must be at most {max_pixels // 1_000_000} megapixels",
    )


def image_too_small(min_width: int, min_height: int) -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "file",
        "image_too_small",
        f"Image must be at least {min_width}×{min_height} px",
    )


def photo_requires_approval() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only approved organizations can upload project photos"
    )


def storage_full() -> HTTPException:
    return HTTPException(
        status.HTTP_507_INSUFFICIENT_STORAGE, "Not enough storage space for new photos"
    )


def unsupported_image() -> HTTPException:
    return field_error(
        status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        "file",
        "unsupported_image",
        "File must be a JPEG, PNG or WebP image",
    )


def project_hidden() -> HTTPException:
    # Прихований адміністратором проєкт заморожено: організація не змінює його, не розглядає
    # заявок і не нараховує годин, доки його не повернуть (задача 510)
    return HTTPException(status.HTTP_409_CONFLICT, "Project is hidden by a platform administrator")


def project_not_hideable() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Only a published project can be hidden")


def project_not_hidden() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Project is not hidden")


def organization_not_blockable() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Only an approved organization can be blocked")


def organization_not_blocked() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Organization is not blocked")


def capacity_below_accepted(accepted: int) -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "capacity",
        "capacity_below_accepted",
        f"Capacity cannot be lower than the number of accepted participants ({accepted})",
    )


def project_incomplete(validation_errors: list[dict[str, Any]]) -> HTTPException:
    """422 з помилками полів проєкту, яких бракує для публікації або які суперечать одне одному.

    Формат — як у помилок валідації тіла запиту FastAPI (loc починається з "body"), і для
    створення опублікованого проєкту, і для публікації збереженої чернетки, і для
    редагування: форма проєкту на фронтенді розбирає їх однаково.
    """
    return HTTPException(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        [
            {"type": error["type"], "loc": ["body", *error["loc"]], "msg": error["msg"]}
            for error in validation_errors
        ],
    )


def already_organization_member() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "User is already a member of this organization")


def join_request_already_pending() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Join request to this organization is already pending"
    )


def join_request_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Join request not found")


def not_join_request_reviewer() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only the owner or an admin can manage join requests"
    )


def join_request_already_reviewed() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Join request has already been reviewed")


def join_request_cancelled() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Join request was cancelled by the volunteer")


def project_already_started() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Project has already started")


# Машинний код: за ним фронтенд відрізняє цей 409 від project_already_started
CANCEL_WINDOW_CLOSED = "cancel_window_closed"


def participation_cancel_closed() -> HTTPException:
    """Схвалену заявку вже не скасувати: до початку події менше години (issue #58)."""
    return HTTPException(
        status.HTTP_409_CONFLICT,
        [
            {
                "type": CANCEL_WINDOW_CLOSED,
                "loc": [],
                "msg": "Accepted participation can no longer be cancelled "
                "less than 1 hour before the start",
            }
        ],
    )


def project_not_open() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Project is not open for applications")


def project_full() -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, "Project has no free places")


def organizer_cannot_apply() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Organization owner or admin cannot apply to its own project"
    )


def project_join_request_already_active() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Join request to this project is already pending or accepted"
    )


def reapply_too_soon(retry_after: int) -> HTTPException:
    return HTTPException(
        status.HTTP_429_TOO_MANY_REQUESTS,
        "Join request to this project was rejected recently, try again later",
        headers={"Retry-After": str(retry_after)},
    )


def applicant_ignored() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Organization does not accept join requests from this user"
    )


def ignore_requires_project_request() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "ignore",
        "ignore_not_supported",
        "Only volunteers who applied to a project can be ignored",
    )


def ignored_user_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Ignored user not found")


def project_adult_only() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "Project is for adults only")


def experience_level_too_low() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "Experience level is too low for this project")


def applicant_not_adult() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Volunteer will be under 18 on the day the project starts"
    )


def applicant_level_too_low() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Volunteer's experience level is too low for this project"
    )


def participants_miss_requirements(count: int) -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT,
        f"Accepted participants would not meet the new requirements ({count})",
    )


def applicant_already_member() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Volunteer is already a member of this organization"
    )


def not_attendance_manager() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "Only organization owner or admin can confirm attendance"
    )


def project_not_finished() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Attendance can be confirmed only after the project has finished"
    )


def project_cancelled_no_attendance() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, "Attendance cannot be confirmed for a cancelled project"
    )


def attendance_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Attendance not found")


def not_accepted_participants(user_ids: list[int]) -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "entries",
        "not_accepted_participants",
        f"Users without an accepted application to this project: {user_ids}",
    )


def attendance_already_confirmed(user_ids: list[int]) -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT,
        "entries",
        "attendance_already_confirmed",
        f"Attendance is already confirmed for users: {user_ids}",
    )


# Ролі й права в організації (задача 508)


def not_role_manager() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "You do not have permission to manage roles in this organization"
    )


def permission_not_held() -> HTTPException:
    # Інакше учасник із правом призначати ролі видав би собі чи іншим будь-яке право
    return field_error(
        status.HTTP_403_FORBIDDEN,
        "permissions",
        "permission_not_held",
        "You cannot grant permissions you do not have",
    )


def role_above_actor() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "You cannot manage a role with permissions you do not have"
    )


def owner_role_immutable() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "The owner role cannot be changed, assigned or deleted"
    )


def owner_membership_immutable() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "The owner's role cannot be changed")


def builtin_role_not_deletable() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "Built-in roles cannot be deleted")


def role_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Role not found")


def unknown_role() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "role_id",
        "role_not_found",
        "Role not found in this organization",
    )


def role_name_taken() -> HTTPException:
    return field_error(
        status.HTTP_409_CONFLICT,
        "name",
        "role_name_taken",
        "Organization already has a role with this name",
    )


def too_many_roles(limit: int) -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT, f"Organization cannot have more than {limit} custom roles"
    )


def member_not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Member not found")


# Склад організації (задача 505)


def not_member_manager() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN,
        "You do not have permission to manage members of this organization",
    )


def owner_cannot_be_removed() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "The owner cannot be removed from the organization"
    )


def owner_cannot_leave() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "The owner cannot leave the organization")


def role_requires_organization_request() -> HTTPException:
    return field_error(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "role_id",
        "role_not_supported",
        "A role can be chosen only when accepting a request to join the organization",
    )


def not_project_feedback_author() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN,
        "Only the participating volunteer can leave feedback about the project",
    )


def not_volunteer_feedback_author() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN,
        "You do not have permission to leave feedback about volunteers of this organization",
    )


def feedback_about_self() -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, "You cannot leave feedback about yourself")


def feedback_requires_hours() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT,
        "Feedback can only be left when credited hours are greater than 0",
    )


def feedback_already_exists() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT,
        "Feedback for this side has already been submitted",
    )


def attendance_volunteer_deleted() -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT,
        "Cannot leave feedback for a deleted user",
    )


def not_volunteer_feedback_viewer() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN,
        "You do not have permission to view feedback about this volunteer",
    )


def not_volunteer_card_viewer() -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, "You do not have permission to view this volunteer"
    )
