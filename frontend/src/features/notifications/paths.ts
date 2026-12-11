import type { RequestsTab } from '@/features/organizations/components/project-requests/utils'
import type { DashboardTab } from '@/features/organizations/pages/OrganizationDashboardPage'
import { NOTIFICATION_TYPES } from './types'
import type {
  AppNotification,
  NotificationPayload,
  NotificationType,
} from './types'

/**
 * Куди веде клік по сповіщенню. Шлях будуємо тут, з type і payload (задача 507): бекенд
 * шляхів фронтенду не знає, тож маршрути можна змінювати, і старі сповіщення ведуть
 * на нові адреси. Повертаємо лише маршрути, які є в router.tsx; null — сповіщення
 * не клікабельне, клік лише позначає його прочитаним.
 */
type PathBuilder = (payload: NotificationPayload) => string | null

const projectPage: PathBuilder = ({ project_id }) =>
  project_id ? `/projects/${project_id}` : null

const organizationPage: PathBuilder = ({ organization_id }) =>
  organization_id ? `/organizations/${organization_id}` : null

/**
 * Кабінет організації. organization_id в URL каже, котрої з організацій користувача
 * стосується сповіщення: кабінет і редагування роблять її активною (useOrganizationFromUrl).
 */
const organizationCabinet =
  (path: string, tab?: DashboardTab | RequestsTab): PathBuilder =>
  ({ organization_id }) => {
    if (!organization_id) return null
    const params = new URLSearchParams()
    if (tab) params.set('tab', tab)
    params.set('organization_id', String(organization_id))
    return `${path}?${params}`
  }

const dashboard = (tab?: DashboardTab) =>
  organizationCabinet('/organization/dashboard', tab)

/**
 * Заявки на проєкт у кабінеті (SCRUM-164) на потрібній вкладці (за замовчуванням — «На
 * розгляді»); без project_id — розділ заявок кабінету
 */
const projectJoinRequests =
  (tab?: RequestsTab): PathBuilder =>
  (payload) =>
    payload.project_id
      ? organizationCabinet(
          `/organization/projects/${payload.project_id}/join-requests`,
          tab,
        )(payload)
      : dashboard('requests')(payload)

/** Підтвердження участі й години проєкту (SCRUM-162); без project_id — кабінет */
const projectAttendances: PathBuilder = (payload) =>
  payload.project_id
    ? organizationCabinet(
        `/organization/projects/${payload.project_id}/attendances`,
      )(payload)
    : dashboard()(payload)

/** Кожен тип мусить мати шлях: новий тип без запису тут не збереться */
const PATHS: Record<NotificationType, PathBuilder> = {
  join_request_received: projectJoinRequests(),
  // Скасованої заявки на вкладці «На розгляді» вже немає
  join_request_cancelled: projectJoinRequests('cancelled'),
  // Рішення щодо заявки: на проєкт — його сторінка, на вступ — сторінка організації
  join_request_accepted: (payload) =>
    payload.project_id ? projectPage(payload) : organizationPage(payload),
  join_request_rejected: (payload) =>
    payload.project_id ? projectPage(payload) : organizationPage(payload),
  project_cancelled: projectPage,
  project_updated: projectPage,
  hours_credited: projectPage,
  // Рівень і баланс годин — у профілі
  level_up: () => '/profile',
  member_role_changed: dashboard('members'),
  // Кабінету колишньому учаснику вже не відкрити
  member_removed: organizationPage,
  review_available: projectPage,
  volunteer_review_available: projectAttendances,
  organization_approved: dashboard(),
  // Організація має виправити дані, тож одразу на редагування
  organization_rejected: organizationCabinet('/organization/edit'),
  organization_submitted: () => '/admin',
  organization_resubmitted: () => '/admin',
  organization_blocked: dashboard(),
  organization_unblocked: dashboard(),
  project_hidden: projectPage,
  project_unhidden: projectPage,
  // Сторінки проєкту вже немає
  project_deleted: () => null,
  project_photo_removed: projectPage,
  // Прийняти чи відхилити запрошення можна на сторінці організації
  organization_invitation_received: organizationPage,
  organization_invitation_accepted: dashboard('members'),
  organization_invitation_declined: dashboard('members'),
}

const isKnownType = (type: string): type is NotificationType =>
  (NOTIFICATION_TYPES as readonly string[]).includes(type)

/**
 * Тип, якого ця збірка ще не знає (бекенд задеплоєно раніше): ведемо на пов'язаний
 * проєкт чи організацію, а не лишаємо сповіщення мертвим.
 */
const fallbackPath = (notification: AppNotification): string | null => {
  const { payload } = notification
  if (payload.project_id) return projectPage(payload)
  return notification.audience_organization_id
    ? dashboard()(payload)
    : organizationPage(payload)
}

export const getNotificationPath = (
  notification: AppNotification,
): string | null =>
  isKnownType(notification.type)
    ? PATHS[notification.type](notification.payload)
    : fallbackPath(notification)
