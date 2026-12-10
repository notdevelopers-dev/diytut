/**
 * Значення NotificationTypeEnum бекенду, у тому ж порядку. Новий тип на бекенді без запису
 * тут валить CI: `npm run check:notification-types` порівнює обидва списки. Контракт типів
 * і payload — у backend/README.md, розділ «Сповіщення».
 */
export const NOTIFICATION_TYPES = [
  'join_request_received',
  'join_request_cancelled',
  'join_request_accepted',
  'join_request_rejected',
  'project_cancelled',
  'project_updated',
  'hours_credited',
  'level_up',
  'member_role_changed',
  'member_removed',
  'review_available',
  'volunteer_review_available',
  'organization_approved',
  'organization_rejected',
  'organization_submitted',
  'organization_resubmitted',
  'organization_blocked',
  'organization_unblocked',
  'project_hidden',
  'project_unhidden',
  'project_deleted',
  'project_photo_removed',
  'organization_invitation_received',
  'organization_invitation_accepted',
  'organization_invitation_declined',
] as const

export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

/** id пов'язаних об'єктів і причина рішення; ключі є завжди, невідомі — null */
export interface NotificationPayload {
  organization_id: number | null
  project_id: number | null
  join_request_id: number | null
  /** Запрошення до організації (organization_invitation_*) */
  invitation_id: number | null
  /** Кого запрошено (у відповідях на запрошення) */
  user_id: number | null
  /** Причина чи коментар адміністратора платформи (є й у message) */
  reason: string | null
}

/** NotificationRead з бекенду */
export interface AppNotification {
  id: number
  // Задеплоєний бекенд може знати тип, якого ця збірка ще не знає
  type: NotificationType | (string & {})
  title: string
  message: string
  is_read: boolean
  /** null — особисте (профіль волонтера); id — для кабінету цієї організації */
  audience_organization_id: number | null
  payload: NotificationPayload
  created_at: string
}

/** Порядок сповіщень за часом створення (app.schemas.notifications.NotificationsSort) */
export type NotificationsSort = 'newest' | 'oldest'

/** GET /api/notifications/page (app.schemas.notifications.NotificationPage) */
export interface NotificationPage {
  items: AppNotification[]
  /** Скільки сповіщень під фільтрами й пошуком */
  total: number
}

/**
 * Кабінет, сповіщення якого показуємо: особисті чи організацій. organizationId: null —
 * кабінети всіх організацій користувача разом.
 */
export type NotificationAudience =
  { kind: 'personal' } | { kind: 'organization'; organizationId: number | null }

/** GET /notifications/unread-count: непрочитані за кабінетами */
export interface UnreadCount {
  count: number
  personal: number
  organizations: { organization_id: number; count: number }[]
}
