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

/** 1 відгук, 2 відгуки, 5 відгуків */
export const reviewsLabel = (count: number) => {
  const tens = count % 100
  const units = count % 10
  if (units === 1 && tens !== 11) return `${count} відгук`
  if (units >= 2 && units <= 4 && (tens < 12 || tens > 14)) {
    return `${count} відгуки`
  }
  return `${count} відгуків`
}

/** 4.67 → «4,7» */
export const formatRating = (rating: number) =>
  rating.toLocaleString('uk-UA', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
