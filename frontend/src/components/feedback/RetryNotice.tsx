interface RetryNoticeProps {
  message: string
  onRetry: () => void
  isRetrying?: boolean
  /** Велика плашка замість списку (даних ще немає) чи рядок поруч зі списком */
  variant?: 'block' | 'inline'
}

/**
 * Помилка завантаження з кнопкою повтору. React Query не повторює 4xx, тож одна відповідь
 * 429 від nginx інакше лишила б розділ порожнім до перезавантаження сторінки. Коли дані
 * вже є, показуйте variant="inline" поруч з ними, а не замість них.
 */
export const RetryNotice = ({
  message,
  onRetry,
  isRetrying = false,
  variant = 'block',
}: RetryNoticeProps) => (
  <div
    role="alert"
    className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-red-700 ${
      variant === 'block'
        ? 'rounded-[5px] border border-red-200 bg-red-50 p-3'
        : 'py-1'
    }`}
  >
    <span>{message}</span>
    <button
      type="button"
      onClick={onRetry}
      disabled={isRetrying}
      className="cursor-pointer rounded-[5px] border border-red-300 bg-white px-3 py-0.5 text-sm text-red-700 hover:bg-red-100 disabled:cursor-wait disabled:opacity-60"
    >
      {isRetrying ? 'Завантаження…' : 'Спробувати ще'}
    </button>
  </div>
)
