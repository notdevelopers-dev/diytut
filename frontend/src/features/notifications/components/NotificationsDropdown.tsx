import { Check } from 'lucide-react'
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
      className="fixed z-40 flex max-h-[min(560px,calc(100dvh-7rem))] flex-col overflow-hidden rounded-2xl border-2 border-[#DCECFF] bg-white shadow-xl"
    >
      <div className="flex items-center justify-between gap-3 border-b-2 border-[#DCECFF] px-4 py-3">
        <span className="text-base font-bold text-black">{title}</span>
        <button
          type="button"
          onClick={() => markAllRead()}
          disabled={unreadCount === 0 || isPending}
          className="cursor-pointer text-xs font-medium text-main hover:text-main-hover disabled:cursor-default disabled:text-[#8B99AA]"
        >
          <Check
            aria-hidden="true"
            className="mr-1 inline size-3.5 align-[-2px]"
          />
          Позначити все прочитаним
        </button>
      </div>

      <UnreadElsewhereLinks
        items={elsewhere}
        className="border-b-2 border-[#DCECFF] bg-[#F3F8FF] px-4 py-2 text-xs text-[#5F6F82]"
      />

      <div className="flex-1 divide-y divide-[#EEF4FB] overflow-y-auto">
        {isLoading ? (
          <p className="px-4 py-6 text-center text-sm text-[#8B99AA]">
            Завантаження...
          </p>
        ) : isError ? (
          <p className="px-4 py-6 text-center text-sm text-red-700">
            Не вдалося завантажити сповіщення
          </p>
        ) : items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[#8B99AA]">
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
        className="border-t-2 border-[#DCECFF] px-4 py-3 text-center text-sm font-medium text-main no-underline hover:bg-[#F3F8FF]"
      >
        Усі сповіщення
      </Link>
    </div>
  )
}
