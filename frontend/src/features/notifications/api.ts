import { apiClient } from '@/lib/api-client'
import type {
  AppNotification,
  NotificationAudience,
  NotificationPage,
  NotificationsSort,
  UnreadCount,
} from './types'

/** Максимум, який бекенд віддає за раз */
export const NOTIFICATIONS_PAGE_SIZE = 50

/** Фільтр бекенду за кабінетом: ?audience=personal або ?audience=organization[&organization_id=] */
const audienceParams = (audience: NotificationAudience) =>
  audience.kind === 'organization' && audience.organizationId !== null
    ? { audience: 'organization', organization_id: audience.organizationId }
    : { audience: audience.kind }

export interface FetchNotificationsParams {
  offset?: number
  unread?: boolean
  /** Пошук у заголовку й тексті; порожній — без пошуку */
  search?: string
  sort?: NotificationsSort
}

/**
 * Сторінка сповіщень кабінету й скільки їх усього під фільтрами. Пошук і сортування —
 * на бекенді, по всіх сповіщеннях, а не лише завантажених.
 */
export const fetchNotifications = async (
  audience: NotificationAudience,
  {
    offset = 0,
    unread = false,
    search = '',
    sort = 'newest',
  }: FetchNotificationsParams = {},
): Promise<NotificationPage> => {
  const { data } = await apiClient.get<NotificationPage>(
    '/notifications/page',
    {
      params: {
        ...audienceParams(audience),
        // Без типових значень у URL: так запит коротший
        ...(unread ? { unread: true } : {}),
        ...(search ? { search } : {}),
        ...(sort !== 'newest' ? { sort } : {}),
        limit: NOTIFICATIONS_PAGE_SIZE,
        offset,
      },
    },
  )
  return data
}

/** Непрочитані всіх кабінетів одним запитом */
export const fetchUnreadCount = async (): Promise<UnreadCount> => {
  const { data } = await apiClient.get<UnreadCount>(
    '/notifications/unread-count',
  )
  return data
}

export const markNotificationRead = async (
  id: number,
): Promise<AppNotification> => {
  const { data } = await apiClient.patch<AppNotification>(
    `/notifications/${id}/read`,
  )
  return data
}

/** Усі сповіщення кабінету — прочитані, одним запитом */
export const markAllNotificationsRead = async (
  audience: NotificationAudience,
): Promise<{ updated: number }> => {
  const { data } = await apiClient.post<{ updated: number }>(
    '/notifications/read-all',
    null,
    { params: audienceParams(audience) },
  )
  return data
}
