import type { ApiErrorCode } from './api-error-codes'

/**
 * Тексти помилок API українською за кодом (`type` у `detail: [{ type, loc, msg, ctx }]`).
 * Англійський `msg` бекенду користувачеві не показуємо ніколи: він для розробників і може
 * змінитися. Тексти без крапки в кінці: під полем форми вона не потрібна, а в загальному
 * повідомленні її додає getApiErrorMessage.
 */

/** Значення для тексту помилки з `ctx` бекенду: ліміти, кількості */
export type ErrorContext = Partial<Record<string, unknown>>
/** Текст помилки: рядок або функція від `ctx` */
export type ErrorText = string | ((ctx: ErrorContext) => string)

const pluralRules = new Intl.PluralRules('uk')

/** Форма слова для числа n: [1, 2–4, 5+] — «1 символ», «2 символи», «5 символів» */
const plural = (n: number, [one, few, many]: [string, string, string]) => {
  const form = pluralRules.select(n)
  return form === 'one' ? one : form === 'few' ? few : many
}

const formatNumber = (n: number) => n.toLocaleString('uk-UA')

/** Число з ctx або null, якщо його немає */
const ctxNumber = (ctx: ErrorContext, key: string): number | null => {
  const value = ctx[key]
  const n = typeof value === 'number' ? value : Number(value)
  return value !== undefined && Number.isFinite(n) ? n : null
}

/**
 * Текст із числом з ctx: «Не більше 5 хештегів». Без числа в ctx — текст без нього, щоб
 * не показати «не більше null».
 */
const withNumber =
  (
    key: string,
    format: (n: number) => string,
    withoutNumber: string,
  ): ((ctx: ErrorContext) => string) =>
  (ctx) => {
    const n = ctxNumber(ctx, key)
    return n === null ? withoutNumber : format(n)
  }

/** «не більше N символів» — родовий відмінок: «1 символу», «2 символів», «5 символів» */
const charactersGenitive = (n: number) =>
  `${formatNumber(n)} ${plural(n, ['символу', 'символів', 'символів'])}`

/**
 * Власні коди бекенду (app.errors.ErrorCode). Тексту немає лише в тих, яких користувач не
 * побачить: такі запити інтерфейс не надсилає (наприклад, роль разом із відмовою). Для них
 * показується загальний текст за статусом (STATUS_MESSAGES).
 * Місце, де потрібен інший текст, передає свій у getApiErrorMessage(…, { messages }).
 */
export const API_ERROR_MESSAGES: Partial<Record<ApiErrorCode, ErrorText>> = {
  // Вхід і реєстрація
  not_authenticated: 'Сесія завершилась. Увійдіть знову',
  registration_expired:
    'Час на завершення реєстрації минув. Увійдіть через Google ще раз',
  email_required: 'Google не передав адресу електронної пошти',
  user_not_found: 'Користувача не знайдено',
  user_already_registered: 'Цей акаунт уже зареєстровано. Оновіть сторінку',
  nickname_taken: 'Цей нікнейм уже зайнято. Оберіть інший',
  city_not_found: 'Оберіть місто зі списку',
  invalid_phone: 'Введіть номер у форматі +380XXXXXXXXX',
  invalid_person_name:
    'Можна вводити лише літери, а між словами — пробіл, дефіс чи апостроф',
  invalid_nickname:
    'Нікнейм може містити лише латинські літери, цифри, «_» і «.»',
  under_min_age: withNumber(
    'min_age',
    (n) =>
      `Платформою можуть користуватися особи від ${n} ${plural(n, ['року', 'років', 'років'])}`,
    'Ви ще замолоді для реєстрації на платформі',
  ),
  birth_date_unrealistic: 'Перевірте дату народження',
  parental_consent_required:
    'Для неповнолітніх потрібна згода батьків або опікунів',
  terms_consent_required: 'Потрібна згода з умовами користування',
  personal_data_consent_required:
    'Потрібна згода на обробку персональних даних',
  null_not_allowed: 'Поле не може бути порожнім',

  // Організації
  no_organization: 'Ви не належите до жодної організації',
  not_organization_member: 'Ви не є учасником цієї організації',
  organization_not_found: 'Організацію не знайдено',
  too_many_organization_drafts: withNumber(
    'limit',
    (n) =>
      `Можна мати не більше ${n} ${plural(n, ['чернетки', 'чернеток', 'чернеток'])}: видаліть непотрібні в профілі або надішліть одну з них`,
    'Забагато чернеток: видаліть непотрібні в профілі',
  ),
  organization_draft_not_found:
    'Чернетку не знайдено: можливо, її вже подали на перевірку чи видалили',
  too_many_organizations: withNumber(
    'limit',
    (n) =>
      `Можна бути учасником щонайбільше ${n} ${plural(n, ['організації', 'організацій', 'організацій'])}. Щоб приєднатися до нової чи створити її, вийдіть з однієї з наявних`,
    'Ви вже досягли ліміту організацій. Щоб приєднатися до нової чи створити її, вийдіть з однієї з наявних',
  ),
  too_many_pending_organizations: withNumber(
    'limit',
    (n) =>
      `На перевірці вже ${n} ${plural(n, ['ваша організація', 'ваші організації', 'ваших організацій'])}. Подати нову можна буде, щойно адміністратор розгляне одну з них`,
    'Ваші організації ще на перевірці. Подати нову можна буде, щойно адміністратор розгляне одну з них',
  ),
  edrpou_taken: 'Організацію з таким кодом ЄДРПОУ вже зареєстровано',
  invalid_email: 'Введіть адресу у форматі name@example.com',
  invalid_edrpou: withNumber(
    'length',
    (n) =>
      `Код ЄДРПОУ має складатися з ${n} ${plural(n, ['цифри', 'цифр', 'цифр'])}`,
    'Неправильний код ЄДРПОУ',
  ),
  invalid_edrpou_checksum:
    'Такого коду ЄДРПОУ не існує: перевірте, чи правильно введено цифри',
  invalid_url: 'Неправильне посилання',
  url_scheme_not_allowed: 'Посилання має починатися з http:// або https://',
  not_organization_editor:
    'Редагувати організацію можуть лише учасники з правом змінювати її профіль',
  not_organization_owner: 'Це може зробити лише власник організації',
  organization_blocked: 'Організацію заблоковано',
  organization_not_approved:
    'Організацію ще не підтверджено: опублікувати проєкт можна буде після підтвердження',
  organization_not_rejected:
    'Подати знову чи видалити можна лише відхилену організацію. Оновіть сторінку',
  organization_already_reviewed: 'Заявку вже розглянуто. Оновіть сторінку',
  field_locked:
    'Це поле можна змінити лише після відхилення заявки організації',

  // Адміністрування
  not_platform_admin: 'Потрібні права адміністратора платформи',
  comment_required: 'Вкажіть причину відмови',
  organization_not_blockable: 'Заблокувати можна лише підтверджену організацію',
  organization_not_blocked: 'Організація не заблокована',
  project_hidden:
    'Проєкт приховав адміністратор платформи: змінювати його поки не можна',
  project_not_hideable: 'Приховати можна лише опублікований проєкт',
  project_not_hidden: 'Проєкт не прихований',

  // Сповіщення й статистика
  notification_not_found: 'Сповіщення не знайдено',
  invalid_period: 'Початок періоду не може бути пізніше за кінець',
  period_too_long: withNumber(
    'max_days',
    (n) =>
      `Період не може бути довшим за ${formatNumber(n)} ${plural(n, ['день', 'дні', 'днів'])}`,
    'Період задовгий',
  ),

  // Проєкти
  project_not_found: 'Проєкт не знайдено',
  not_project_manager:
    'Створювати проєкти можуть лише учасники організації з правом керувати проєктами',
  not_project_publisher:
    'Публікувати проєкти можуть лише учасники організації з правом керувати проєктами',
  not_project_editor:
    'Змінювати проєкти можуть лише учасники організації з правом керувати проєктами',
  not_project_canceller:
    'Скасовувати проєкти можуть лише учасники організації з правом скасування',
  not_project_completer:
    'Завершувати проєкти можуть лише учасники організації з правом керувати проєктами',
  project_not_draft: 'Опублікувати можна лише чернетку',
  project_not_cancellable:
    'Скасувати можна лише опублікований проєкт, який ще не завершився',
  project_not_completable:
    'Завершити можна лише опублікований проєкт, який ще не завершився',
  project_not_started: 'Завершити проєкт можна лише після його початку',
  project_cancelled: 'Проєкт скасовано',
  project_not_editable: 'Завершений чи скасований проєкт змінити не можна',
  capacity_below_accepted: withNumber(
    'accepted',
    (n) =>
      `Місць не може бути менше, ніж уже схвалених учасників (${formatNumber(n)})`,
    'Місць не може бути менше, ніж уже схвалених учасників',
  ),
  participants_miss_requirements: withNumber(
    'count',
    (n) =>
      `Нові вимоги не виконують уже схвалені учасники (${formatNumber(n)})`,
    'Нові вимоги не виконують уже схвалені учасники',
  ),
  ends_before_start: 'Завершення має бути пізніше за початок',
  starts_in_past: 'Початок має бути в майбутньому',
  date_out_of_range: (ctx) => {
    const minYear = ctxNumber(ctx, 'min_year')
    const maxYear = ctxNumber(ctx, 'max_year')
    return minYear !== null && maxYear !== null
      ? `Дата має бути між ${minYear} і ${maxYear} роком`
      : 'Дата поза допустимими межами'
  },
  location_required: 'Для офлайн-проєкту вкажіть місто й адресу',
  too_many_categories: withNumber(
    'max_count',
    (n) =>
      `Оберіть не більше ${n} ${plural(n, ['категорії', 'категорій', 'категорій'])}`,
    'Забагато категорій',
  ),
  too_many_tags: withNumber(
    'max_count',
    (n) => `Не більше ${n} ${plural(n, ['хештегу', 'хештегів', 'хештегів'])}`,
    'Забагато хештегів',
  ),
  tag_empty: 'Хештег не може бути порожнім',
  tag_too_long: withNumber(
    'max_length',
    (n) => `Хештег може мати не більше ${charactersGenitive(n)}`,
    'Хештег задовгий',
  ),
  invalid_tag: 'Хештег може містити лише літери, цифри, «_», «-» і апостроф',
  too_many_unapproved_projects: withNumber(
    'limit',
    (n) =>
      `До підтвердження організації можна створити щонайбільше ${n} ${plural(n, ['проєкт', 'проєкти', 'проєктів'])}. Більше — після підтвердження`,
    'До підтвердження організації більше проєктів створити не можна',
  ),
  too_many_new_projects: withNumber(
    'limit',
    (n) =>
      `За добу організація може створити щонайбільше ${n} ${plural(n, ['проєкт', 'проєкти', 'проєктів'])}. Спробуйте пізніше`,
    'Організація створила забагато проєктів за добу. Спробуйте пізніше',
  ),

  // Фото проєкту
  file_too_large: withNumber(
    'max_mb',
    (n) => `Файл має бути не більшим за ${formatNumber(n)} МБ`,
    'Файл завеликий',
  ),
  image_too_large: withNumber(
    'max_megapixels',
    (n) => `Зображення має бути не більшим за ${formatNumber(n)} Мп`,
    'Зображення завелике',
  ),
  image_too_small: (ctx) => {
    const width = ctxNumber(ctx, 'min_width')
    const height = ctxNumber(ctx, 'min_height')
    return width !== null && height !== null
      ? `Зображення має бути щонайменше ${width}×${height} px`
      : 'Зображення замале'
  },
  unsupported_image: 'Підтримуються лише зображення JPEG, PNG і WebP',
  photo_requires_approval:
    'Завантажувати фото можуть лише підтверджені організації',
  storage_full: 'На сервері забракло місця для фото. Спробуйте пізніше',

  // Запити на вступ до організації
  already_organization_member: 'Ви вже учасник цієї організації',
  join_request_already_pending: 'Ви вже надіслали запит до цієї організації',
  join_request_not_found: 'Запит не знайдено',
  not_join_request_reviewer:
    'Розглядати запити можуть лише учасники організації з таким правом',
  join_request_already_reviewed: 'Запит уже розглянуто. Оновіть сторінку',
  join_request_cancelled: 'Волонтер уже скасував цей запит',
  cannot_review_own_request: 'Не можна розглянути власний запит',

  // Запити на участь у проєкті
  project_already_started: 'Проєкт уже розпочався',
  cancel_window_closed: 'Час на скасування схваленого запиту минув',
  project_not_open: 'Проєкт не приймає запитів',
  project_full: 'На проєкті не лишилося вільних місць',
  organizer_cannot_apply:
    'Ви розглядаєте запити цієї організації, тож не можете подати запит на її проєкт',
  project_join_request_already_active: 'Ви вже надіслали запит на цей проєкт',
  reapply_too_soon:
    'Ваш запит нещодавно відхилили. Повторний можна надіслати пізніше',
  applicant_ignored: 'Організація не приймає ваших запитів',
  ignored_user_not_found: 'Користувача немає в списку ігнорованих',
  project_adult_only: 'Проєкт лише для повнолітніх',
  experience_level_too_low:
    'Ваш рівень досвіду поки нижчий, ніж потрібно для цього проєкту',
  applicant_not_adult:
    'На день початку проєкту волонтерові ще не виповниться 18 років',
  applicant_level_too_low:
    'Рівень досвіду волонтера нижчий, ніж вимагає проєкт',
  applicant_already_member: 'Волонтер уже є учасником організації',
  applicant_too_many_organizations: withNumber(
    'limit',
    (n) =>
      `Волонтер уже учасник ${n} ${plural(n, ['організації', 'організацій', 'організацій'])}, це ліміт. Прийняти запит можна буде, коли він вийде з однієї з них, а відхилити — й зараз`,
    'Волонтер уже досяг ліміту організацій: прийняти запит не можна, а відхилити — можна',
  ),

  // Підтвердження участі
  not_attendance_manager:
    'Підтверджувати участь можуть лише учасники організації з правом нараховувати години',
  project_not_finished:
    'Підтвердити участь можна лише після завершення проєкту',
  project_cancelled_no_attendance:
    'Проєкт скасовано: підтвердити участь не можна',
  attendance_not_found: 'Запис про участь не знайдено',
  not_accepted_participants:
    'Серед обраних є волонтери без схваленого запиту на цей проєкт',
  attendance_already_confirmed:
    'Участь частини волонтерів уже підтверджено. Оновіть сторінку',
  attendance_about_self:
    'Свої години не можна підтвердити чи змінити: це робить інший організатор',

  // Ролі й склад організації
  not_role_manager: 'Керувати ролями можуть лише учасники з таким правом',
  permission_not_held: 'Не можна видати права, яких немає у вас',
  role_above_actor: 'Не можна змінювати роль із правами, яких немає у вас',
  owner_role_immutable:
    'Роль власника не можна змінити, призначити чи видалити',
  owner_membership_immutable: 'Роль власника не можна змінити',
  builtin_role_not_deletable: 'Вбудовані ролі не можна видалити',
  role_not_found: 'Роль не знайдено',
  role_name_taken: 'Роль із такою назвою вже є',
  too_many_roles: withNumber(
    'limit',
    (n) =>
      `В організації може бути не більше ${n} ${plural(n, ['власної ролі', 'власних ролей', 'власних ролей'])}`,
    'Забагато власних ролей',
  ),
  member_not_found: 'Учасника не знайдено',
  not_member_manager:
    'Керувати складом організації можуть лише учасники з таким правом',
  owner_cannot_be_removed: 'Власника не можна видалити з організації',
  owner_cannot_leave: 'Власник не може вийти з організації',

  // Відгуки
  not_project_feedback_author:
    'Відгук про проєкт може залишити лише волонтер, який брав у ньому участь',
  not_volunteer_feedback_author:
    'Залишати відгуки про волонтерів можуть лише учасники організації з таким правом',
  feedback_about_self: 'Не можна залишити відгук про себе',
  feedback_requires_hours: 'Відгук можна залишити лише після нарахування годин',
  feedback_already_exists: 'Відгук уже залишено',
  attendance_volunteer_deleted:
    'Користувача видалено: відгук залишити не можна',
  // Картку й відгуки бачать лише пов'язані з волонтером організації; для неіснуючого
  // волонтера бекенд відповідає так само, тож текст не каже, чи він існує
  not_volunteer_card_viewer: 'Картка цього волонтера вам недоступна',
  not_volunteer_feedback_viewer: 'Відгуки про цього волонтера вам недоступні',

  // Запрошення до організації
  invitations_require_approval:
    'Запрошувати учасників можна після підтвердження організації',
  invitee_not_found:
    'Немає зареєстрованого користувача з такою поштою чи нікнеймом',
  invitee_already_member: 'Цей користувач уже учасник організації',
  invitee_has_join_request:
    'Цей користувач уже подав заявку на вступ: розгляньте її у вхідних запитах',
  invitation_already_pending: 'Цього користувача вже запрошено',
  invitation_not_found: 'Запрошення не знайдено',
  invitation_already_answered:
    'На запрошення вже відповіли або його відкликали. Оновіть сторінку',
  invitation_pending:
    'Організація вже запросила вас: прийміть запрошення на її сторінці',

  // Передача власності
  ownership_transfer_to_self: 'Ви вже власник цієї організації',
}

/**
 * Власні коди, текст яких не каже, якого поля стосується («Неправильне посилання»): у
 * загальному повідомленні getApiErrorMessage додає назву поля, якщо її знає.
 */
export const FIELD_RELATIVE_CODES: ReadonlySet<string> = new Set<ApiErrorCode>([
  'invalid_person_name',
  'null_not_allowed',
  'invalid_url',
  'url_scheme_not_allowed',
])

/**
 * Стандартні коди валідації pydantic, які може повернути бекенд. Вони загальні: форма, що
 * показує помилку під полем, сама каже, якого поля вона стосується, а для загального
 * повідомлення назву поля підставляє getApiErrorMessage(…, { fields }).
 * Невідомий код (наприклад, перейменований у новій версії pydantic) показується загальним
 * текстом за статусом.
 */
export const PYDANTIC_ERROR_MESSAGES = {
  missing: 'Обов’язкове поле',
  string_too_short: (ctx: ErrorContext) => {
    const n = ctxNumber(ctx, 'min_length')
    return n === null || n <= 1
      ? 'Поле не може бути порожнім'
      : `Щонайменше ${n} ${plural(n, ['символ', 'символи', 'символів'])}`
  },
  string_too_long: withNumber(
    'max_length',
    (n) => `Не більше ${charactersGenitive(n)}`,
    'Задовгий текст',
  ),
  string_pattern_mismatch: 'Неправильний формат',
  too_short: (ctx: ErrorContext) => {
    const n = ctxNumber(ctx, 'min_length')
    return n === null || n <= 1
      ? 'Оберіть хоча б одне значення'
      : `Оберіть щонайменше ${n} ${plural(n, ['значення', 'значення', 'значень'])}`
  },
  too_long: withNumber(
    'max_length',
    (n) => `Не більше ${n} ${plural(n, ['значення', 'значень', 'значень'])}`,
    'Забагато значень',
  ),
  greater_than: withNumber(
    'gt',
    (n) => `Має бути більше за ${formatNumber(n)}`,
    'Замале значення',
  ),
  greater_than_equal: withNumber(
    'ge',
    (n) => `Має бути не менше ${formatNumber(n)}`,
    'Замале значення',
  ),
  less_than: withNumber(
    'lt',
    (n) => `Має бути менше за ${formatNumber(n)}`,
    'Завелике значення',
  ),
  less_than_equal: withNumber(
    'le',
    (n) => `Має бути не більше ${formatNumber(n)}`,
    'Завелике значення',
  ),
  int_parsing: 'Введіть ціле число',
  int_type: 'Введіть ціле число',
  int_from_float: 'Введіть ціле число',
  float_parsing: 'Введіть число',
  float_type: 'Введіть число',
  decimal_parsing: 'Введіть число',
  decimal_type: 'Введіть число',
  decimal_max_places: withNumber(
    'decimal_places',
    (n) =>
      `Не більше ${n} ${plural(n, ['знака', 'знаків', 'знаків'])} після коми`,
    'Забагато знаків після коми',
  ),
  decimal_max_digits: 'Забагато цифр',
  date_parsing: 'Неправильна дата',
  date_type: 'Неправильна дата',
  date_from_datetime_parsing: 'Неправильна дата',
  date_from_datetime_inexact: 'Неправильна дата',
  datetime_parsing: 'Неправильні дата й час',
  datetime_type: 'Неправильні дата й час',
  datetime_from_date_parsing: 'Неправильні дата й час',
  timezone_aware: 'Неправильні дата й час',
  enum: 'Оберіть значення зі списку',
  literal_error: 'Оберіть значення зі списку',
  bool_parsing: 'Неправильне значення',
  bool_type: 'Неправильне значення',
  string_type: 'Неправильне значення',
  list_type: 'Неправильне значення',
  value_error: 'Неправильне значення',
  extra_forbidden: 'Зайве поле',
  json_invalid: 'Сервер не зміг прочитати запит',
} satisfies Record<string, ErrorText>

export type PydanticErrorCode = keyof typeof PYDANTIC_ERROR_MESSAGES

/** Помилка поля для загального повідомлення, коли окремого речення для неї немає */
export const fieldErrorSentence = (label: string, text: string) =>
  `Перевірте поле «${label}»: ${text.charAt(0).toLowerCase()}${text.slice(1)}`

/**
 * Найчастіші стандартні помилки в загальному повідомленні, окремими реченнями з назвою поля:
 * «Заповніть поле «Назва»» замість «Назва: обов’язкове поле». Решта — fieldErrorSentence.
 */
export const PYDANTIC_FIELD_MESSAGES: Partial<
  Record<PydanticErrorCode, (label: string, ctx: ErrorContext) => string>
> = {
  missing: (label) => `Заповніть поле «${label}»`,
  string_too_short: (label, ctx) => {
    const n = ctxNumber(ctx, 'min_length')
    return n === null || n <= 1
      ? `Заповніть поле «${label}»`
      : `Поле «${label}» має містити щонайменше ${n} ${plural(n, ['символ', 'символи', 'символів'])}`
  },
  string_too_long: (label, ctx) => {
    const n = ctxNumber(ctx, 'max_length')
    return n === null
      ? `Задовгий текст у полі «${label}»`
      : `Поле «${label}» може містити не більше ${charactersGenitive(n)}`
  },
}

/**
 * Загальний текст за статусом відповіді, якщо для коду помилки тексту немає (або коду немає
 * взагалі: 404 неіснуючого шляху, 429 від nginx). 5xx і мережеві помилки отримують текст
 * місця виклику (fallback), бо він каже, що саме не вдалося.
 */
export const STATUS_MESSAGES: Partial<Record<number, string>> = {
  401: 'Сесія завершилась. Увійдіть знову',
  403: 'У вас немає прав на цю дію',
  404: 'Не знайдено: можливо, дані вже видалено',
  409: 'Дані вже змінилися. Оновіть сторінку й спробуйте знову',
  413: 'Файл завеликий',
  415: 'Цей формат файлу не підтримується',
  422: 'Перевірте введені дані',
  429: 'Забагато запитів. Спробуйте трохи пізніше',
}
