import { useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/hooks'
import {
  setProfileMode,
  switchToOrganization,
  useActiveOrganization,
  useProfileMode,
} from '@/features/users/profileMode'
import { USER_SCOPED_META } from '@/lib/query-client'
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
} from './api'
import type {
  AppNotification,
  NotificationAudience,
  NotificationPage,
  NotificationsSort,
  UnreadCount,
} from './types'
import { getUnreadElsewhere, inAudience, mapUnread, unreadFor } from './utils'

export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const
const UNREAD_COUNT_QUERY_KEY = [
  ...NOTIFICATIONS_QUERY_KEY,
  'unread-count',
] as const
const LIST_QUERY_KEY = [...NOTIFICATIONS_QUERY_KEY, 'list'] as const

const audienceKey = (audience: NotificationAudience) =>
  audience.kind === 'personal'
    ? (['personal'] as const)
    : (['organization', audience.organizationId ?? 'all'] as const)

/** Як часто перевіряти нові сповіщення, поки сторінка відкрита */
const REFRESH_MS = 30_000

const PERSONAL: NotificationAudience = { kind: 'personal' }

/**
 * Кабінет, сповіщення якого показуємо: у режимі організації — активної (SCRUM-158), інакше
 * особисті. Нове в інших організаціях показує підказка з лічильника; перемикання
 * організації показує вже її сповіщення.
 */
export const useNotificationAudience = (): NotificationAudience => {
  const mode = useProfileMode()
  const { organization } = useActiveOrganization()
  const organizationId = organization?.id ?? null
  return useMemo(
    () =>
      mode === 'organization' && organizationId !== null
        ? { kind: 'organization', organizationId }
        : PERSONAL,
    [mode, organizationId],
  )
}

/** Без заповненої анкети бекенд сповіщень не віддає */
const useNotificationsEnabled = () => {
  const { isAuthenticated, isProfileComplete } = useAuth()
  return isAuthenticated && isProfileComplete
}

/**
 * Непрочитані: поточного кабінету (для лічильника) і підказка про інші кабінети.
 * Один легкий запит на всі кабінети раз на 30 с — саме його й опитує шапка, а не список.
 */
export const useUnreadCount = () => {
  const audience = useNotificationAudience()
  const { data } = useQuery({
    queryKey: UNREAD_COUNT_QUERY_KEY,
    queryFn: fetchUnreadCount,
    // Сповіщення особисті: після виходу прибираємо їх із кешу
    meta: USER_SCOPED_META,
    enabled: useNotificationsEnabled(),
    refetchInterval: REFRESH_MS,
  })
  const { organizations } = useActiveOrganization()
  const elsewhere = useMemo(
    () =>
      data
        ? getUnreadElsewhere(
            data,
            audience,
            new Map(organizations.map((org) => [org.id, org.name])),
          )
        : [],
    [data, audience, organizations],
  )
  return {
    // undefined — ще не відомо (вантажиться чи запит не вдався), а не «нуль»
    current: data ? unreadFor(data, audience) : undefined,
    /** Інші кабінети з непрочитаними (для кнопок перемикання) */
    elsewhere,
  }
}

/**
 * Перемкнути режим на кабінет (null — профіль волонтера, id — ця організація) і, як
 * перемикач у меню, відкрити профіль: інакше на екрані лишилася б сторінка іншого кабінету,
 * а кабінет організації з ?organization_id= ще й повернув би попередню активну організацію.
 * Сторінка сповіщень сама показує сповіщення нового кабінету, тож з неї не йдемо.
 */
export const useOpenNotificationCabinet = () => {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  return (organizationId: number | null) => {
    if (organizationId === null) setProfileMode('volunteer')
    else switchToOrganization(organizationId)
    if (pathname !== '/notifications') void navigate('/profile')
  }
}

/** Скільки сповіщень уже завантажено на всіх сторінках */
const loadedCount = (pages: NotificationPage[]) =>
  pages.reduce((sum, page) => sum + page.items.length, 0)

/**
 * Сповіщення поточного кабінету; фільтрують, шукають і сортують на бекенді. До 50 за
 * раз, «Показати ще» довантажує наступні. `unread` — лише непрочитані, `search` — пошук
 * у заголовку й тексті, `sort` — нові чи старі спершу. `total` — скільки їх усього під
 * фільтрами й пошуком (undefined, поки невідомо).
 */
export const useNotifications = ({
  unread = false,
  enabled = true,
  search = '',
  sort = 'newest' as NotificationsSort,
} = {}) => {
  const audience = useNotificationAudience()
  const isAllowed = useNotificationsEnabled()
  // unread перед кабінетом: так списки лише непрочитаних інвалідуються за префіксом
  const listKey = [
    ...LIST_QUERY_KEY,
    unread ? 'unread' : 'all',
    ...audienceKey(audience),
  ]
  const query = useInfiniteQuery({
    queryKey: [...listKey, { search, sort }],
    queryFn: ({ pageParam }) =>
      fetchNotifications(audience, { offset: pageParam, unread, search, sort }),
    meta: USER_SCOPED_META,
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const loaded = loadedCount(pages)
      return lastPage.items.length > 0 && loaded < lastPage.total
        ? loaded
        : undefined
    },
    enabled: isAllowed && enabled,
    // Поки шукаємо чи змінюємо порядок, лишаємо попередній список того самого кабінету й
    // вкладки, щоб він не блимав порожнечею; сповіщень іншого кабінету не показуємо
    placeholderData: (previous, previousQuery) =>
      JSON.stringify(previousQuery?.queryKey.slice(0, -1)) ===
      JSON.stringify(listKey)
        ? previous
        : undefined,
    // Опитується лише поки список на екрані (випадний список чи сторінка) і лише перша
    // сторінка: оновлення перезавантажує всі довантажені сторінки, і після «Показати ще»
    // кожне опитування коштувало б дедалі більше запитів зі спільного ліміту nginx. Про нове
    // тоді однаково скаже лічильник у шапці
    refetchInterval: (query) =>
      (query.state.data?.pages.length ?? 0) > 1 ? false : REFRESH_MS,
  })
  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  )
  const total = query.data?.pages.at(-1)?.total
  return { ...query, items, total, audience }
}

/** Позначаємо прочитаними в кеші одразу, не чекаючи відповіді */
const setReadInLists = (
  queryClient: QueryClient,
  isAffected: (n: AppNotification) => boolean,
) =>
  queryClient.setQueriesData<InfiniteData<NotificationPage, number>>(
    { queryKey: LIST_QUERY_KEY },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((n) =>
            isAffected(n) ? { ...n, is_read: true } : n,
          ),
        })),
      },
  )

const updateUnread = (
  queryClient: QueryClient,
  change: Parameters<typeof mapUnread>[1],
) =>
  queryClient.setQueryData<UnreadCount>(
    UNREAD_COUNT_QUERY_KEY,
    (counts) => counts && mapUnread(counts, change),
  )

/**
 * Списки лише непрочитаних. Прочитане з них зникає, тож зсуваються і зсуви (offset)
 * наступних сторінок: після позначки перезавантажуємо їх цілком, інакше «Показати ще»
 * пропустило б стільки сповіщень, скільки позначено.
 */
const refetchUnreadLists = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: [...LIST_QUERY_KEY, 'unread'] })

const useRefreshNotifications = () => {
  const queryClient = useQueryClient()
  return () =>
    queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY })
}

export const useMarkNotificationRead = () => {
  const queryClient = useQueryClient()
  const refresh = useRefreshNotifications()
  return useMutation({
    mutationFn: (notification: AppNotification) =>
      markNotificationRead(notification.id),
    onMutate: (notification) => {
      setReadInLists(queryClient, (n) => n.id === notification.id)
      updateUnread(queryClient, (cabinetId, count) =>
        cabinetId === notification.audience_organization_id
          ? Math.max(count - 1, 0)
          : count,
      )
    },
    onError: () => void refresh(),
    // Лічильник рахує бекенд: звіряємося з ним після кожної позначки
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: UNREAD_COUNT_QUERY_KEY })
      void refetchUnreadLists(queryClient)
    },
  })
}

/** «Позначити все прочитаним» для поточного кабінету: один POST /notifications/read-all */
export const useMarkAllRead = () => {
  const queryClient = useQueryClient()
  const refresh = useRefreshNotifications()
  const audience = useNotificationAudience()
  return useMutation({
    mutationFn: () => markAllNotificationsRead(audience),
    onMutate: () => {
      setReadInLists(queryClient, (n) =>
        inAudience(audience, n.audience_organization_id),
      )
      updateUnread(queryClient, (cabinetId, count) =>
        inAudience(audience, cabinetId) ? 0 : count,
      )
    },
    onSettled: () => void refresh(),
  })
}
