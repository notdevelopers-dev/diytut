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
