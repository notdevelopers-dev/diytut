import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useMarkAllRead, useNotifications, useUnreadCount } from '../hooks'
import { NotificationItem } from './NotificationItem'
import { UnreadElsewhereLinks } from './UnreadElsewhereLinks'

/** Скільки останніх сповіщень показувати у випадному списку */
const DROPDOWN_LIMIT = 6

/**
 * Випадний список сповіщень під дзвіночком (SCRUM-136): останні сповіщення
 * поточного кабінету, «Позначити все прочитаним», підказка про нове в інших
 * кабінетах і перехід до всіх сповіщень.
 */
export const NotificationsDropdown = ({
  style,
  onClose,
}: {
  /** Положення на екрані (рахує дзвіночок) */
  style: CSSProperties
  onClose: () => void
}) => {
  const { items, isLoading, isError, audience } = useNotifications()
  const { current, elsewhere } = useUnreadCount()
  // Поки лічильник невідомий (вантажиться чи запит не вдався) — хоча б із завантаженого
  const unreadCount = current ?? items.filter((n) => !n.is_read).length
  const { mutate: markAllRead, isPending } = useMarkAllRead()
  const title =
    audience.kind === 'organization' ? 'Сповіщення організації' : 'Сповіщення'

  return (
    <div
      role="dialog"
      aria-label={title}
      style={style}
      className="fixed z-40 flex max-h-[min(560px,calc(100dvh-7rem))] flex-col overflow-hidden rounded-2xl border border-main-light bg-white shadow-xl"
    >
      <div className="flex items-center justify-between gap-3 border-b border-main-light px-4 py-3">
        <span className="text-base font-bold text-black">{title}</span>
        <button
          type="button"
          onClick={() => markAllRead()}
          disabled={unreadCount === 0 || isPending}
          className="cursor-pointer text-xs font-medium text-black underline-offset-2 hover:underline disabled:cursor-default disabled:text-muted disabled:no-underline"
        >
          ✓ Позначити все прочитаним
        </button>
      </div>

      <UnreadElsewhereLinks
        items={elsewhere}
        className="border-b border-main-light bg-main-faint px-4 py-2 text-xs text-muted-strong"
      />

      <div className="flex-1 divide-y divide-main-light overflow-y-auto">
        {isLoading ? (
          <p className="px-4 py-6 text-center text-sm text-muted-strong">
            Завантаження...
          </p>
        ) : isError ? (
          <p className="px-4 py-6 text-center text-sm text-red-700">
            Не вдалося завантажити сповіщення
          </p>
        ) : items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-strong">
            Сповіщень поки немає
          </p>
        ) : (
          items
            .slice(0, DROPDOWN_LIMIT)
            .map((n) => (
              <NotificationItem
                key={n.id}
                notification={n}
                compact
                onOpen={onClose}
              />
            ))
        )}
      </div>

      <Link
        to="/notifications"
        onClick={onClose}
        className="border-t border-main-light px-4 py-3 text-center text-sm font-medium text-black no-underline hover:bg-main-faint"
      >
        Усі сповіщення
      </Link>
    </div>
  )
}
