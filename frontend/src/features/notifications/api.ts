import { apiClient } from '@/lib/api-client'
import type {
  AppNotification,
  NotificationAudience,
  UnreadCount,
} from './types'

/** Максимум, який бекенд віддає за раз */
export const NOTIFICATIONS_PAGE_SIZE = 50

/** Фільтр бекенду за кабінетом: ?audience=personal або ?audience=organization[&organization_id=] */
const audienceParams = (audience: NotificationAudience) =>
  audience.kind === 'organization' && audience.organizationId !== null
    ? { audience: 'organization', organization_id: audience.organizationId }
    : { audience: audience.kind }

export const fetchNotifications = async (
  audience: NotificationAudience,
  { offset = 0, unread = false }: { offset?: number; unread?: boolean } = {},
): Promise<AppNotification[]> => {
  const { data } = await apiClient.get<AppNotification[]>('/notifications', {
    params: {
      ...audienceParams(audience),
      // Без unread=false у URL: так запит коротший, а бекенд і так віддає всі
      ...(unread ? { unread: true } : {}),
      limit: NOTIFICATIONS_PAGE_SIZE,
      offset,
    },
  })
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
