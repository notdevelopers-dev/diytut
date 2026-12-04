import { isAxiosError } from 'axios'

/** HTTP-статус відповіді або undefined, якщо відповіді не було (мережа тощо) */
export const getErrorStatus = (err: unknown): number | undefined =>
  isAxiosError(err) ? err.response?.status : undefined

/** Поле `detail` відповіді бекенду: рядок або список помилок у форматі FastAPI */
const getApiErrorDetail = (err: unknown): unknown =>
  isAxiosError<{ detail?: unknown }>(err)
    ? err.response?.data?.detail
    : undefined

/**
 * Машинні коди помилок (`detail: [{ type }]`), напр. `cancel_window_closed`: за ними, а не
 * за англійським текстом, можна розрізнити відповіді з тим самим статусом.
 */
export const getApiErrorTypes = (err: unknown): string[] => {
  const detail = getApiErrorDetail(err)
  if (!Array.isArray(detail)) return []
  return detail
    .map((item: unknown) => (item as { type?: unknown } | null)?.type)
    .filter((type): type is string => typeof type === 'string')
}

/** Помилка одного поля з відповіді бекенду */
export interface ApiFieldError {
  /** Машинний код: `nickname_taken`, `string_pattern_mismatch`, `value_error`… */
  type: string
  /** Англійський текст бекенду: показувати користувачеві лише як запасний варіант */
  msg: string
}

/**
 * Помилки полів тіла запиту (`detail: [{ type, loc: ['body', field], msg }]`) за назвою
 * поля, по першій на поле. Так відповідають і валідація FastAPI (422), і `field_error`
 * бекенду (зокрема 409 `nickname_taken`). Рядковий `detail` і помилки поза тілом запиту
 * сюди не потрапляють: їх показує `getApiErrorMessage`.
 */
export const getApiFieldErrors = (
  err: unknown,
): Partial<Record<string, ApiFieldError>> => {
  const detail = getApiErrorDetail(err)
  if (!Array.isArray(detail)) return {}
  const errors: Partial<Record<string, ApiFieldError>> = {}
  for (const item of detail as unknown[]) {
    const { type, loc, msg } = (item ?? {}) as {
      type?: unknown
      loc?: unknown
      msg?: unknown
    }
    if (!Array.isArray(loc) || loc[0] !== 'body') continue
    const field: unknown = loc[1]
    if (typeof field !== 'string' || errors[field]) continue
    errors[field] = {
      type: typeof type === 'string' ? type : '',
      msg: typeof msg === 'string' ? msg : '',
    }
  }
  return errors
}

/**
 * Текст помилки бекенду: рядок `detail` або повідомлення помилок полів FastAPI
 * (`detail: [{ msg }]`, у тому ж форматі віддає й `field_error`).
 */
export const getApiErrorMessage = (err: unknown, fallback: string): string => {
  const detail = getApiErrorDetail(err)
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item: unknown) => (item as { msg?: unknown } | null)?.msg)
      .filter((msg): msg is string => typeof msg === 'string')
    if (messages.length) return messages.join('. ')
  }
  return fallback
}
