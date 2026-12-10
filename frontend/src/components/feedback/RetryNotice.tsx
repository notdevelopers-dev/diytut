import { CircleAlert } from 'lucide-react'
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
    className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm ${
      variant === 'block'
        ? 'rounded-xl border border-danger/40 bg-white px-4 py-3 text-black'
        : 'py-1 text-danger-strong'
    }`}
  >
    <span className="flex items-center gap-2">
      {variant === 'block' && (
        <CircleAlert
          aria-hidden="true"
          className="size-4 shrink-0 text-danger-strong"
        />
      )}
      {message}
    </span>
    <button
      type="button"
      onClick={onRetry}
      disabled={isRetrying}
      className="h-8 cursor-pointer rounded-full border border-main-border bg-white px-4 text-sm font-medium text-black transition-colors hover:bg-main-faint disabled:cursor-wait disabled:opacity-60"
    >
      {isRetrying ? 'Завантаження…' : 'Спробувати ще'}
    </button>
  </div>
)
