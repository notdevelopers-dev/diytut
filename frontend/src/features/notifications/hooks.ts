import { useMemo } from 'react'
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/hooks'
import { useProfileMode } from '@/features/users/profileMode'
import { USER_SCOPED_META } from '@/lib/query-client'
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
  NOTIFICATIONS_PAGE_SIZE,
} from './api'
import type {
  AppNotification,
  NotificationAudience,
  UnreadCount,
} from './types'
import {
  describeUnreadElsewhere,
  inAudience,
  mapUnread,
  unreadFor,
} from './utils'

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
 * Кабінети всіх організацій користувача разом. Обрати одну з кількох організацій
 * фронтенд поки не вміє, а показувати лише організацію за замовчуванням означало б
 * сховати сповіщення решти. Коли з'явиться активна організація (SCRUM-158), передавати
 * тут її id: { kind: 'organization', organizationId: active.id }.
 */
const ALL_ORGANIZATIONS: NotificationAudience = {
  kind: 'organization',
  organizationId: null,
}

/** Кабінет, сповіщення якого показуємо: у режимі організації — організацій, інакше особисті */
export const useNotificationAudience = (): NotificationAudience =>
  useProfileMode() === 'organization' ? ALL_ORGANIZATIONS : PERSONAL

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
  return {
    // undefined — ще не відомо (вантажиться чи запит не вдався), а не «нуль»
    current: data ? unreadFor(data, audience) : undefined,
    elsewhere: data ? describeUnreadElsewhere(data, audience) : null,
  }
}

/**
 * Сповіщення поточного кабінету, нові спершу; фільтрує бекенд. До 50 за раз, «Показати
 * ще» довантажує наступні. `unread` — лише непрочитані.
 */
export const useNotifications = ({ unread = false, enabled = true } = {}) => {
  const audience = useNotificationAudience()
  const isAllowed = useNotificationsEnabled()
  const query = useInfiniteQuery({
    queryKey: [...LIST_QUERY_KEY, ...audienceKey(audience), { unread }],
    queryFn: ({ pageParam }) =>
      fetchNotifications(audience, { offset: pageParam, unread }),
    meta: USER_SCOPED_META,
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.length === NOTIFICATIONS_PAGE_SIZE
        ? pages.length * NOTIFICATIONS_PAGE_SIZE
        : undefined,
    enabled: isAllowed && enabled,
    // Опитується лише поки список на екрані (випадний список чи сторінка)
    refetchInterval: REFRESH_MS,
  })
  const items = useMemo(() => query.data?.pages.flat() ?? [], [query.data])
  return { ...query, items, audience }
}

/** Позначаємо прочитаними в кеші одразу, не чекаючи відповіді */
const setReadInLists = (
  queryClient: QueryClient,
  isAffected: (n: AppNotification) => boolean,
) =>
  queryClient.setQueriesData<InfiniteData<AppNotification[], number>>(
    { queryKey: LIST_QUERY_KEY },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) =>
          page.map((n) => (isAffected(n) ? { ...n, is_read: true } : n)),
        ),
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
  queryClient.invalidateQueries({
    queryKey: LIST_QUERY_KEY,
    predicate: (query) =>
      (query.queryKey.at(-1) as { unread?: boolean } | undefined)?.unread ===
      true,
  })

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
