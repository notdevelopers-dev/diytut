import { Check } from 'lucide-react'
import { useState } from 'react'
import { useLastKnown } from '@/hooks/useLastKnown'
import { useSearchQuery } from '@/hooks/useSearchQuery'
import { pluralUk } from '@/lib/plural'
import { SEARCH_MAX_LENGTH } from '@/lib/search'
import { useMarkAllRead, useNotifications, useUnreadCount } from '../hooks'
import { NotificationItem } from '../components/NotificationItem'
import { UnreadElsewhereLinks } from '../components/UnreadElsewhereLinks'
import type { NotificationsSort } from '../types'

type Tab = 'all' | 'unread'

/** «1 нове сповіщення», «2 нові сповіщення», «5 нових сповіщень» */
const pluralNew = (n: number) =>
  `${n} ${pluralUk(n, 'нове сповіщення', 'нові сповіщення', 'нових сповіщень')}`

/**
 * Усі сповіщення поточного кабінету (/notifications). Вигляд — за макетом Figma
 * «Сповіщення організації»: заголовок, вкладки, пошук і сортування. Кнопок
 * «Схвалити» / «Відхилити» тут немає — це розгляд заявок (FE-203).
 */
export const NotificationsPage = () => {
  const [tab, setTab] = useState<Tab>('all')
  const [search, setSearch] = useState('')
  const searchQuery = useSearchQuery(search)
  const [sort, setSort] = useState<NotificationsSort>('newest')
  // Пошук і порядок — на бекенді, по всіх сповіщеннях кабінету. Кожен список вантажиться
  // й опитується, лише поки відкрита його вкладка
  const all = useNotifications({
    enabled: tab === 'all',
    search: searchQuery,
    sort,
  })
  // «Непрочитані» фільтрує бекенд: серед перших 50 завантажених їх може й не бути
  const unread = useNotifications({
    unread: true,
    enabled: tab === 'unread',
    search: searchQuery,
    sort,
  })
  const {
    items,
    isLoading,
    isError,
    isPlaceholderData,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = tab === 'unread' ? unread : all
  const { audience } = all
  // Лічильник «Усі» — без пошуку, тож береться зі списку «Усі», коли пошуку немає (порядок
  // на кількість не впливає). Під пошуком і на вкладці «Непрочитані» — останній відомий для
  // цього кабінету: окремого запиту на лічильник немає
  const allTotal = useLastKnown(
    searchQuery === '' && !all.isPlaceholderData ? all.total : undefined,
    audience.kind === 'personal'
      ? 'personal'
      : `org-${audience.organizationId}`,
  )
  const { current, elsewhere } = useUnreadCount()
  // Поки лічильник невідомий (вантажиться чи запит не вдався) — хоча б із завантаженого
  const unreadCount = current ?? all.items.filter((n) => !n.is_read).length
  const { mutate: markAllRead, isPending } = useMarkAllRead()

  const title =
    audience.kind === 'organization' ? 'Сповіщення організації' : 'Сповіщення'

  const tabs: { id: Tab; label: string; count: number | undefined }[] = [
    { id: 'all', label: 'Усі', count: allTotal },
    { id: 'unread', label: 'Непрочитані', count: unreadCount },
  ]

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-5 px-4 py-6 sm:px-8">
      {/* Заголовок і «Позначити все прочитаним» */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <h1 className="w-fit rounded-xl bg-info px-4 py-1.5 text-2xl font-normal text-black">
            {title}
          </h1>
          <p className="text-sm text-[#5F6F82]">
            {unreadCount > 0
              ? `${pluralNew(unreadCount)} ${pluralUk(unreadCount, 'чекає', 'чекають', 'чекають')} на вас`
              : 'Нових сповіщень немає'}
          </p>
          <UnreadElsewhereLinks
            items={elsewhere}
            className="text-xs text-[#5F6F82]"
          />
        </div>
        <button
          type="button"
          onClick={() => markAllRead()}
          disabled={unreadCount === 0 || isPending}
          className="cursor-pointer text-sm font-medium text-black hover:text-main disabled:cursor-default disabled:text-[#8B99AA]"
        >
          <Check
            aria-hidden="true"
            className="mr-1 inline size-3.5 align-[-2px]"
          />
          Позначити все прочитаним
        </button>
      </div>

      {/* Вкладки */}
      <div role="tablist" className="flex gap-2 border-b border-[#DCECFF] pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex cursor-pointer items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.id
                ? 'bg-main text-white'
                : 'bg-[#DCECFF] text-black hover:bg-[#cde2fe]'
            }`}
          >
            {t.label}
            {/* Поки кількість невідома, не показуємо нуль */}
            {t.count !== undefined && (
              <span
                className={`rounded-full px-1.5 text-xs ${
                  tab === t.id ? 'bg-white text-main' : 'bg-white text-black'
                }`}
              >
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Пошук і сортування */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Пошук у сповіщеннях"
          aria-label="Пошук у сповіщеннях"
          maxLength={SEARCH_MAX_LENGTH}
          className="h-10 w-full rounded-full border border-main bg-[#DCECFF] px-5 text-sm text-black placeholder:text-[#8B99AA] focus:ring-2 focus:ring-main/40 focus:outline-none sm:flex-1"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as NotificationsSort)}
          aria-label="Сортування"
          className="h-10 rounded-full border border-main bg-white px-4 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none"
        >
          <option value="newest">Спочатку нові</option>
          <option value="oldest">Спочатку старі</option>
        </select>
      </div>

      {/* Список */}
      <div className="overflow-hidden rounded-2xl border-2 border-[#DCECFF] bg-white">
        {isLoading ? (
          <p className="px-4 py-10 text-center text-sm text-[#8B99AA]">
            Завантаження сповіщень...
          </p>
        ) : isError ? (
          <div className="flex flex-col items-center gap-3 px-4 py-10">
            <p className="text-sm text-red-700">
              Не вдалося завантажити сповіщення
            </p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="cursor-pointer rounded-full bg-main px-5 py-2 text-sm font-medium text-white"
            >
              Спробувати знову
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-[#8B99AA]">
            {searchQuery
              ? 'Нічого не знайдено'
              : tab === 'unread'
                ? 'Усі сповіщення прочитано'
                : 'Сповіщень поки немає'}
          </p>
        ) : (
          // Поки вантажиться новий пошук чи порядок, попередній список приглушений
          <div
            aria-busy={isPlaceholderData}
            className={`divide-y divide-[#EEF4FB] transition-opacity ${
              isPlaceholderData ? 'opacity-50' : ''
            }`}
          >
            {items.map((n) => (
              <NotificationItem key={n.id} notification={n} />
            ))}
          </div>
        )}
      </div>

      {hasNextPage && (
        <button
          type="button"
          onClick={() => void fetchNextPage()}
          disabled={isFetchingNextPage}
          className="mx-auto cursor-pointer rounded-full border border-main bg-white px-6 py-2 text-sm font-medium text-main hover:bg-[#F3F8FF] disabled:opacity-60"
        >
          {isFetchingNextPage ? 'Завантаження...' : 'Показати ще'}
        </button>
      )}
    </div>
  )
}

export default NotificationsPage
