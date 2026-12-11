import type { OrgRole } from '@/types/common'
import type { OrgPermission, OrganizationRole } from '@/types/organization'

/** Права в порядку бекенду (OrgPermissionEnum) з підписами для форми ролі */
export const ORG_PERMISSIONS: {
  key: OrgPermission
  label: string
  description: string
}[] = [
  {
    key: 'edit_organization',
    label: 'Редагувати профіль',
    description: 'Змінювати назву, контакти й опис організації',
  },
  {
    key: 'review_requests',
    label: 'Розглядати заявки',
    description:
      'Приймати й відхиляти заявки на вступ і на проєкти, керувати ігнором',
  },
  {
    key: 'manage_members',
    label: 'Керувати учасниками',
    description:
      'Запрошувати учасників, відкликати запрошення й видаляти учасників з організації',
  },
  {
    key: 'assign_roles',
    label: 'Керувати ролями',
    description:
      'Створювати, змінювати й видаляти ролі, призначати їх учасникам',
  },
  {
    key: 'manage_projects',
    label: 'Керувати проєктами',
    description: 'Створювати, змінювати, публікувати й завершувати проєкти',
  },
  {
    key: 'cancel_projects',
    label: 'Скасовувати проєкти',
    description: 'Скасовувати опубліковані проєкти',
  },
  {
    key: 'credit_hours',
    label: 'Нараховувати години',
    description: 'Підтверджувати участь волонтерів і нараховувати їм години',
  },
  {
    key: 'leave_reviews',
    label: 'Залишати відгуки',
    description: 'Залишати відгуки про волонтерів після нарахування годин',
  },
]

export const PERMISSION_LABELS = Object.fromEntries(
  ORG_PERMISSIONS.map((p) => [p.key, p.label]),
) as Record<OrgPermission, string>

/** Ліміт власних ролей бекенду */
export const MAX_CUSTOM_ROLES = 20

/** Кольори вбудованих ролей з макета: власник — зелений, адміністратор — жовтий, учасник — блакитний */
const SYSTEM_ROLE_TONE: Record<OrgRole, string> = {
  owner: 'bg-[#B5F291]',
  admin: 'bg-info',
  member: 'bg-main',
}

/** Власні ролі — по колу з палітри, стабільно за id ролі */
const CUSTOM_ROLE_TONES = [
  'bg-[#E3D5FF]',
  'bg-[#FFD6E0]',
  'bg-[#CFF3E8]',
  'bg-[#FFE3C2]',
  'bg-[#D9E4F5]',
]

export const roleTone = (role: {
  role_id?: number
  id?: number
  role?: OrgRole | null
  system_key?: OrgRole | null
}) => {
  const key = role.system_key ?? role.role
  if (key) return SYSTEM_ROLE_TONE[key]
  const id = role.role_id ?? role.id ?? 0
  return CUSTOM_ROLE_TONES[id % CUSTOM_ROLE_TONES.length]
}

/**
 * Чи всі права ролі є в того, хто діє: бекенд дозволяє змінювати, призначати й видаляти
 * лише такі ролі й лише учасників з ними («не вище за себе»)
 */
export const isWithinPermissions = (
  rolePermissions: readonly OrgPermission[],
  actorPermissions: readonly OrgPermission[],
) => rolePermissions.every((p) => actorPermissions.includes(p))

/**
 * Права, яких користувач позбудеться, якщо його роль отримає next. Бекенд таку зміну
 * дозволяє, тож інтерфейс попереджає: зняти з себе «Керувати ролями» в ролі адміністратора
 * — і повернути його зможе лише власник
 */
export const lostPermissions = (
  current: readonly OrgPermission[],
  next: readonly OrgPermission[],
) => current.filter((p) => !next.includes(p))

/** «Керувати ролями», «Нараховувати години» — для тексту попередження */
export const formatPermissionList = (permissions: readonly OrgPermission[]) =>
  permissions.map((p) => `«${PERMISSION_LABELS[p]}»`).join(', ')

export const isOwnerRole = (role: Pick<OrganizationRole, 'system_key'>) =>
  role.system_key === 'owner'
