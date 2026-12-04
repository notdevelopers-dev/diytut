import { isAxiosError } from 'axios'
import type { ApiErrorCode } from './api-error-codes'
import {
  API_ERROR_MESSAGES,
  FIELD_RELATIVE_CODES,
  fieldErrorSentence,
  PYDANTIC_ERROR_MESSAGES,
  PYDANTIC_FIELD_MESSAGES,
  STATUS_MESSAGES,
} from './api-error-messages'
import type {
  ErrorContext,
  ErrorText,
  PydanticErrorCode,
} from './api-error-messages'

/**
 * Одна помилка бекенду з `detail: [{ type, loc, msg, ctx }]` (README бекенду, «Помилки API»).
 * `msg` англійською і лише для розробників, тож сюди не потрапляє.
 */
export interface ApiErrorItem {
  /** Машинний код: app.errors.ErrorCode або стандартний код pydantic (`missing` тощо) */
  type: string
  /** `[]` — запит загалом, `['body', поле]` чи `['query', параметр]` — конкретне поле */
  loc: readonly (string | number)[]
  /** Ліміти й кількості для тексту: `{ max_count: 5 }` */
  ctx: ErrorContext
}

/** Тексти конкретного місця: перекривають загальні з api-error-messages.ts */
export type ApiErrorMessages = Partial<
  Record<ApiErrorCode | PydanticErrorCode, ErrorText>
>

export interface ApiErrorOptions {
  /** Свої тексти для кодів, напр. з поясненням, що сталося зі списком на сторінці */
  messages?: ApiErrorMessages
  /**
   * Назви полів форми за полями запиту (`{ title: 'Назва' }`), щоб помилка поля в загальному
   * повідомленні казала, якого поля стосується: «Заповніть поле «Назва»». Стандартну помилку
   * pydantic без назви поля не показуємо, а лишаємо загальний текст за статусом.
   */
  fields?: Partial<Record<string, string>>
}

/** HTTP-статус відповіді або undefined, якщо відповіді не було (мережа тощо) */
export const getErrorStatus = (err: unknown): number | undefined =>
  isAxiosError(err) ? err.response?.status : undefined

/** Поле `detail` відповіді бекенду: список помилок або рядок (404 і 405 самого FastAPI) */
const getApiErrorDetail = (err: unknown): unknown =>
  isAxiosError<{ detail?: unknown }>(err)
    ? err.response?.data?.detail
    : undefined

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Помилки відповіді бекенду; порожній список, якщо відповідь не в форматі `detail: [...]` */
export const getApiErrors = (err: unknown): ApiErrorItem[] => {
  const detail = getApiErrorDetail(err)
  if (!Array.isArray(detail)) return []
  return detail.flatMap((raw: unknown): ApiErrorItem[] => {
    if (!isRecord(raw) || typeof raw.type !== 'string') return []
    const loc = Array.isArray(raw.loc)
      ? raw.loc.filter(
          (part: unknown): part is string | number =>
            typeof part === 'string' || typeof part === 'number',
        )
      : []
    return [{ type: raw.type, loc, ctx: isRecord(raw.ctx) ? raw.ctx : {} }]
  })
}

/**
 * Машинні коди помилок (`detail: [{ type }]`), напр. `cancel_window_closed`: за ними, а не
 * за англійським текстом, можна розрізнити відповіді з тим самим статусом.
 */
export const getApiErrorTypes = (err: unknown): string[] =>
  getApiErrors(err).map((item) => item.type)

/** Чи є серед помилок відповіді помилка з кодом `code` */
export const hasApiError = (err: unknown, code: ApiErrorCode): boolean =>
  getApiErrorTypes(err).includes(code)

/**
 * Поле запиту, якого стосується помилка: `tags` для `loc: ['body', 'tags', 2]`. Для помилок
 * запиту загалом (`[]`) і кількох полів разом (`['body']`) — undefined.
 */
export const apiErrorField = (item: ApiErrorItem): string | undefined => {
  const [source, field] = item.loc
  return (source === 'body' || source === 'query') && typeof field === 'string'
    ? field
    : undefined
}

// Коди й поля приходять із мережі: «constructor» не має знайти метод Object
const lookup = <T>(
  table: Partial<Record<string, T>>,
  key: string,
): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined)

const resolve = (text: ErrorText, ctx: ErrorContext) =>
  typeof text === 'function' ? text(ctx) : text

/**
 * Український текст помилки, без крапки в кінці (для підпису під полем), або undefined,
 * якщо тексту для коду немає. Порядок: `messages` місця виклику, власні коди бекенду,
 * стандартні коди pydantic.
 */
export const apiErrorText = (
  item: ApiErrorItem,
  messages: ApiErrorMessages = {},
): string | undefined => {
  const text =
    lookup(messages, item.type) ??
    lookup(API_ERROR_MESSAGES, item.type) ??
    lookup(PYDANTIC_ERROR_MESSAGES, item.type)
  return text === undefined ? undefined : resolve(text, item.ctx)
}

/** Речення для загального повідомлення: з крапкою, якщо текст не закінчується розділовим знаком */
const sentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`)

/** Текст однієї помилки для загального повідомлення або undefined, якщо показати нічого */
const describe = (
  item: ApiErrorItem,
  { messages = {}, fields = {} }: ApiErrorOptions,
): string | undefined => {
  const text = apiErrorText(item, messages)
  if (text === undefined || Object.hasOwn(messages, item.type)) return text
  const field = apiErrorField(item)
  const label = field === undefined ? undefined : lookup(fields, field)
  if (Object.hasOwn(API_ERROR_MESSAGES, item.type)) {
    return label !== undefined && FIELD_RELATIVE_CODES.has(item.type)
      ? fieldErrorSentence(label, text)
      : text
  }
  // Стандартна помилка pydantic («Обов’язкове поле») поза формою зрозуміла лише з назвою поля
  if (label === undefined) return undefined
  const sentence = lookup(PYDANTIC_FIELD_MESSAGES, item.type)
  return sentence === undefined
    ? fieldErrorSentence(label, text)
    : sentence(label, item.ctx)
}

/**
 * Загальне повідомлення про помилки `items`: їхні тексти реченнями через пробіл, або
 * undefined, якщо жодної показати не можна. Для форм, що частину помилок уже показали під
 * полями, а решту — над формою.
 */
export const formatApiErrors = (
  items: readonly ApiErrorItem[],
  options: ApiErrorOptions = {},
): string | undefined => {
  const texts = [
    ...new Set(
      items
        .map((item) => describe(item, options))
        .filter((text): text is string => text !== undefined),
    ),
  ]
  return texts.length > 0 ? texts.map(sentence).join(' ') : undefined
}

/**
 * Текст помилки запиту для користувача, завжди українською: тексти помилок за кодами
 * (`options.messages`, потім api-error-messages.ts), інакше загальний текст за статусом
 * («У вас немає прав на цю дію»), інакше `fallback` — для 5xx і мережевих помилок, де
 * лише місце виклику знає, що саме не вдалося. Англійський `msg` бекенду не показується.
 */
export const getApiErrorMessage = (
  err: unknown,
  fallback: string,
  options: ApiErrorOptions = {},
): string => {
  const message = formatApiErrors(getApiErrors(err), options)
  if (message !== undefined) return message
  const status = getErrorStatus(err)
  const statusText = status === undefined ? undefined : STATUS_MESSAGES[status]
  return statusText === undefined ? fallback : sentence(statusText)
}

/**
 * Тексти помилок за полями запиту (`loc: ['body', поле]`), без крапки — для підписів під
 * полями: перша помилка кожного поля. Помилок без поля чи без тексту тут немає, їх покаже
 * getApiErrorMessage чи formatApiErrors.
 */
export const getApiFieldErrors = (
  err: unknown,
  messages?: ApiErrorMessages,
): Partial<Record<string, string>> => {
  const result: Partial<Record<string, string>> = {}
  for (const item of getApiErrors(err)) {
    const field = apiErrorField(item)
    if (field === undefined || Object.hasOwn(result, field)) continue
    const text = apiErrorText(item, messages)
    if (text !== undefined) result[field] = text
  }
  return result
}
