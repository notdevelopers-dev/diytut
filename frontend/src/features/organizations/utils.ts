import type { OrganizationData } from '@/features/auth/types'
import type { OrgRole, OrgStatus } from '@/types/common'

const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  owner: 'Власник',
  admin: 'Адміністратор',
  member: 'Учасник',
}

const ORG_STATUS_LABELS: Record<OrgStatus, string> = {
  pending: 'На перевірці',
  approved: 'Підтверджена',
  rejected: 'Відхилена',
  blocked: 'Заблокована',
}

/** Підпис ролі; для невідомої ролі не вигадуємо «Власник» */
export const getOrgRoleLabel = (role: string | undefined): string =>
  (role && ORG_ROLE_LABELS[role as OrgRole]) || 'Невідома роль'

export const getOrgStatusLabel = (status: string | undefined): string | null =>
  (status && ORG_STATUS_LABELS[status as OrgStatus]) || null

/**
 * Чи можна редагувати профіль організації. Повторює перевірку бекенду
 * (PATCH /organizations/me): лише owner чи admin і лише не заблокована організація.
 */
export const canEditOrganization = (
  org: OrganizationData | null | undefined,
): boolean =>
  Boolean(org) &&
  (org?.role === 'owner' || org?.role === 'admin') &&
  org?.status !== 'blocked'

/** Назви полів форми організації для помилок бекенду поза полем (getApiErrorMessage) */
export const ORGANIZATION_FIELD_LABELS: Partial<Record<string, string>> = {
  name: 'Назва організації',
  email: 'Електронна пошта',
  phone: 'Телефон',
  city_id: 'Місто',
  description: 'Опис організації',
  edrpou: 'Код ЄДРПОУ',
  website: 'Сайт',
  social_links: 'Соцмережі',
}

/** Пошта підтримки для питань щодо перевірки (як SUPPORT_EMAIL бекенду) */
export const SUPPORT_EMAIL = 'diytut-support@googlegroups.com'

/** Скільки триває перевірка організації (REVIEW_TERM бекенду) */
export const REVIEW_TERM = 'до 3 робочих днів'
