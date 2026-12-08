import { useMemo, useState } from 'react'
import { CheckCheck, Search } from 'lucide-react'
import {
  actionButtonClass,
  EmptyNote,
  PageHeader,
  pageContainerClass,
  pageHeaderMutedClass,
  pillTabId,
  pillTabPanelId,
  PillTabs,
  searchFieldClass,
  searchInputClass,
} from '@/components/ui'
import type { PillTab } from '@/components/ui'
import { pluralUk } from '@/lib/plural'
import { useMarkAllRead, useNotifications, useUnreadCount } from '../hooks'
import { NotificationItem } from '../components/NotificationItem'
import { UnreadElsewhereLinks } from '../components/UnreadElsewhereLinks'

type Tab = 'all' | 'unread'
type Sort = 'newest' | 'oldest'

/** «1 нове сповіщення», «2 нові сповіщення», «5 нових сповіщень» */
const pluralNew = (n: number) =>
  `${n} ${pluralUk(n, 'нове сповіщення', 'нові сповіщення', 'нових сповіщень')}`

/**
 * Усі сповіщення поточного кабінету (/notifications): кремова шапка з лічильником і
 * «Позначити все прочитаним», далі картка з вкладками, пошуком, сортуванням і списком.
 * Кнопок «Схвалити» / «Відхилити» тут немає — це розгляд заявок (FE-203).
 */
export const NotificationsPage = () => {
  const [tab, setTab] = useState<Tab>('all')
  // Кожен список вантажиться й опитується, лише поки відкрита його вкладка; дані іншої
  // лишаються в кеші (для лічильника «Усі»)
  const all = useNotifications({ enabled: tab === 'all' })
  // «Непрочитані» фільтрує бекенд: серед перших 50 завантажених їх може й не бути
  const unread = useNotifications({ unread: true, enabled: tab === 'unread' })
  const {
    items,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = tab === 'unread' ? unread : all
  const { audience } = all
  const { current, elsewhere } = useUnreadCount()
  // Поки лічильник невідомий (вантажиться чи запит не вдався) — хоча б із завантаженого
  const unreadCount = current ?? all.items.filter((n) => !n.is_read).length
  const { mutate: markAllRead, isPending } = useMarkAllRead()
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('newest')

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    const filtered = query
      ? items.filter(
          (n) =>
            n.title.toLowerCase().includes(query) ||
            n.message.toLowerCase().includes(query),
        )
      : items
    // Бекенд віддає нові спершу
    return sort === 'newest' ? filtered : [...filtered].reverse()
  }, [items, search, sort])

  const title =
    audience.kind === 'organization' ? 'Сповіщення організації' : 'Сповіщення'

  const tabs: PillTab<Tab>[] = [
    // Скільки всього, бекенд не каже: «50+», якщо завантажено не все
    {
      id: 'all',
      label: 'Усі',
      count: `${all.items.length}${all.hasNextPage ? '+' : ''}`,
    },
    { id: 'unread', label: 'Непрочитані', count: String(unreadCount) },
  ]

  return (
    <div className="pb-10">
      <PageHeader>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold text-black sm:text-3xl">
              {title}
            </h1>
            <p className={`text-sm ${pageHeaderMutedClass}`}>
              {unreadCount > 0
                ? `${pluralNew(unreadCount)} ${pluralUk(unreadCount, 'чекає', 'чекають', 'чекають')} на вас`
                : 'Нових сповіщень немає'}
            </p>
            <UnreadElsewhereLinks
              items={elsewhere}
              className={`text-sm ${pageHeaderMutedClass}`}
            />
          </div>
          <button
            type="button"
            onClick={() => markAllRead()}
            disabled={unreadCount === 0 || isPending}
            className={`${actionButtonClass.secondary} disabled:cursor-default disabled:opacity-50`}
          >
            <CheckCheck aria-hidden="true" className="size-4" />
            Позначити все прочитаним
          </button>
        </div>
      </PageHeader>

      <div className={`${pageContainerClass} mt-5 flex flex-col gap-4`}>
        <section
          aria-label="Сповіщення"
          className="@container flex flex-col rounded-xl border border-main-light bg-white"
        >
          {/* Вкладки, пошук і сортування над списком */}
          <div className="flex flex-col gap-3 border-b border-main-light p-4 @2xl:flex-row @2xl:items-center sm:px-5">
            <PillTabs
              tabs={tabs}
              value={tab}
              onChange={setTab}
              label="Сповіщення за станом"
              idPrefix="notifications"
            />
            <div className="flex flex-col gap-2 sm:flex-row @2xl:ml-auto">
              <label className={`${searchFieldClass} @2xl:w-64`}>
                <Search
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-strong"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Пошук у сповіщеннях"
                  aria-label="Пошук у сповіщеннях"
                  className={searchInputClass}
                />
              </label>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
                aria-label="Сортування"
                className="h-10 cursor-pointer rounded-full border border-main-border bg-white px-4 text-sm text-black focus:border-main focus:ring-2 focus:ring-main/30 focus:outline-none"
              >
                <option value="newest">Спочатку нові</option>
                <option value="oldest">Спочатку старі</option>
              </select>
            </div>
          </div>

          <div
            role="tabpanel"
            id={pillTabPanelId('notifications')}
            aria-labelledby={pillTabId('notifications', tab)}
            className="overflow-hidden rounded-b-xl"
          >
            {isLoading ? (
              <div
                aria-busy="true"
                className="flex animate-pulse flex-col gap-2 p-4"
              >
                <div className="h-16 rounded-lg bg-main-light" />
                <div className="h-16 rounded-lg bg-main-light" />
              </div>
            ) : isError ? (
              <EmptyNote
                title="Не вдалося завантажити сповіщення"
                text="Перевірте з’єднання й спробуйте ще раз."
              >
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className={`${actionButtonClass.primary} mt-2`}
                >
                  Спробувати знову
                </button>
              </EmptyNote>
            ) : visible.length === 0 ? (
              <EmptyNote
                title={
                  search.trim()
                    ? 'Нічого не знайдено'
                    : tab === 'unread'
                      ? 'Усе прочитано'
                      : 'Сповіщень поки немає'
                }
                text={
                  search.trim()
                    ? 'Спробуйте інше слово.'
                    : tab === 'unread'
                      ? 'Нові сповіщення з’являться тут.'
                      : 'Тут з’являться відповіді на заявки, зміни в проєктах і нараховані години.'
                }
              />
            ) : (
              <div className="divide-y divide-main-light">
                {visible.map((n) => (
                  <NotificationItem key={n.id} notification={n} />
                ))}
              </div>
            )}
          </div>
        </section>

        {hasNextPage && (
          <button
            type="button"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
            className="mx-auto h-10 cursor-pointer rounded-full border border-main bg-white px-6 text-sm font-medium text-black hover:bg-main-faint disabled:cursor-wait disabled:opacity-60"
          >
            {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
          </button>
        )}
      </div>
    </div>
  )
}

export default NotificationsPage
