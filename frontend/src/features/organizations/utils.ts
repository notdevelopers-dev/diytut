import type { OrgRole, OrgStatus } from '@/types/common'
import type { OrgPermission } from '@/types/organization'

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
export const getOrgRoleLabel = (role: string | null | undefined): string =>
  (role && ORG_ROLE_LABELS[role as OrgRole]) || 'Невідома роль'

/**
 * Підпис ролі учасника: назва з бекенду (власна роль чи перейменована вбудована), а без
 * неї — за ключем вбудованої ролі
 */
export const getMembershipRoleLabel = (membership: {
  role?: string | null
  role_name?: string
}): string => membership.role_name || getOrgRoleLabel(membership.role)

export const getOrgStatusLabel = (status: string | undefined): string | null =>
  (status && ORG_STATUS_LABELS[status as OrgStatus]) || null

/** Членство з правами: зі списку організацій користувача або з /auth/me */
type MembershipRights =
  { permissions?: OrgPermission[]; status?: OrgStatus } | null | undefined

/**
 * Чи можна в організації дію з правом permission. Повторює перевірку бекенду
 * (require_permission з lock): є право і організацію не заблоковано. Права — за
 * permissions, а не за ключем ролі: власна роль може мати право, а в адміністратора
 * його можуть забрати
 */
const canChange = (org: MembershipRights, permission: OrgPermission) =>
  Boolean(org?.permissions?.includes(permission)) && org?.status !== 'blocked'

/** Чи можна редагувати профіль організації (PATCH /organizations/me) */
export const canEditOrganization = (org: MembershipRights): boolean =>
  canChange(org, 'edit_organization')

/** Чи можна створювати й редагувати проєкти організації */
export const canManageProjects = (org: MembershipRights): boolean =>
  canChange(org, 'manage_projects')

/**
 * Кабінет організації: з organization_id він робить саме її активною (useOrganizationFromUrl),
 * тож зі сторінки проєкту чужої зараз організації повертаємося в її кабінет
 */
export const organizationDashboardPath = (
  organizationId?: number | null,
): string =>
  organizationId && organizationId > 0
    ? `/organization/dashboard?organization_id=${organizationId}`
    : '/organization/dashboard'

/** Чи можна скасовувати проєкти організації (окреме право, не потребує manage_projects) */
export const canCancelProjects = (org: MembershipRights): boolean =>
  canChange(org, 'cancel_projects')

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
  avatar: 'Аватарка',
}

/** Пошта підтримки для питань щодо перевірки (як SUPPORT_EMAIL бекенду) */
export const SUPPORT_EMAIL = 'diytut-support@googlegroups.com'

/** Скільки триває перевірка організації (REVIEW_TERM бекенду) */
export const REVIEW_TERM = 'до 3 робочих днів'
