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
import { describeUnreadElsewhere, unreadFor } from './utils'

export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const
const UNREAD_COUNT_QUERY_KEY = [
  ...NOTIFICATIONS_QUERY_KEY,
  'unread-count',
] as const
const LIST_QUERY_KEY = [...NOTIFICATIONS_QUERY_KEY, 'list'] as const

const audienceKey = (audience: NotificationAudience) =>
  audience.kind === 'personal'
    ? (['personal'] as const)
    : (['organization', audience.organizationId] as const)

/** Як часто перевіряти нові сповіщення, поки сторінка відкрита */
const REFRESH_MS = 30_000

/**
 * Кабінет, сповіщення якого показуємо: у режимі організації — її кабінет, інакше особисті.
 * Організація — з /auth/me (за замовчуванням на бекенді). Коли фронтенд навчиться
 * перемикатися між кількома організаціями (SCRUM-158), брати тут активну.
 */
export const useNotificationAudience = (): NotificationAudience => {
  const { user } = useAuth()
  const mode = useProfileMode()
  // У даних входу id може прийти рядком
  const organizationId = user?.organization ? Number(user.organization.id) : 0
  return useMemo(
    () =>
      mode === 'organization' && organizationId > 0
        ? { kind: 'organization', organizationId }
        : { kind: 'personal' },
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
  return {
    current: data ? unreadFor(data, audience) : 0,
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

/** Зменшує лічильник кабінету organizationId (null — особистого) на `by` (за замовчуванням — до 0) */
const decreaseUnread = (
  queryClient: QueryClient,
  organizationId: number | null,
  by = Infinity,
) =>
  queryClient.setQueryData<UnreadCount>(UNREAD_COUNT_QUERY_KEY, (counts) => {
    if (!counts) return counts
    const current =
      organizationId === null
        ? counts.personal
        : (counts.organizations.find(
            (item) => item.organization_id === organizationId,
          )?.count ?? 0)
    const removed = Math.min(current, by)
    return {
      count: counts.count - removed,
      personal:
        organizationId === null ? counts.personal - removed : counts.personal,
      organizations: counts.organizations
        .map((item) =>
          item.organization_id === organizationId
            ? { ...item, count: item.count - removed }
            : item,
        )
        .filter((item) => item.count > 0),
    }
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
      decreaseUnread(queryClient, notification.audience_organization_id, 1)
    },
    onError: () => void refresh(),
    // Лічильник рахує бекенд: звіряємося з ним після кожної позначки
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: UNREAD_COUNT_QUERY_KEY }),
  })
}

/** «Позначити все прочитаним» для поточного кабінету: один POST /notifications/read-all */
export const useMarkAllRead = () => {
  const queryClient = useQueryClient()
  const refresh = useRefreshNotifications()
  const audience = useNotificationAudience()
  const organizationId =
    audience.kind === 'organization' ? audience.organizationId : null
  return useMutation({
    mutationFn: () => markAllNotificationsRead(audience),
    onMutate: () => {
      setReadInLists(
        queryClient,
        (n) => n.audience_organization_id === organizationId,
      )
      decreaseUnread(queryClient, organizationId)
    },
    onSettled: () => void refresh(),
  })
}
