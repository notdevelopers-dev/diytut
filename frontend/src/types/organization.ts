import type { OrgRole, OrgStatus } from './common'
import type { Project } from './project'

/** Елемент GET /api/organizations (app.schemas.organizations.OrganizationListItem) */
export interface OrganizationListItem {
  id: number
  name: string
  email: string
  phone: string
  city_id: number
  description: string | null
  status: OrgStatus
  created_at: string
}

/** GET /api/organizations/:id (app.schemas.organizations.OrganizationDetailRead) */
export interface OrganizationDetail extends OrganizationListItem {
  edrpou: string | null
  /** Сайт організації (абсолютна адреса http(s)); null — не вказано */
  website: string | null
  /** Соцмережі (до 5 посилань http(s)) у порядку, в якому їх ввели */
  social_links: string[]
  /** Є на сторінці організації, але не в каталозі: там аватарки не показуються */
  avatar: OrgAvatar
  /** Опубліковані проєкти організації */
  projects: Project[]
  /** Середня оцінка відгуків волонтерів про її проєкти; `null`, якщо відгуків немає */
  average_rating: number | null
  reviews_count: number
  /** Підтверджені волонтерські години в її проєктах (Decimal рядком, напр. "12.50") */
  volunteer_hours: string
  volunteers_count: number
}

/**
 * Учасник у GET /api/organizations/{id}/members (OrganizationMemberListItem): з роллю й
 * датою вступу, без контактів
 */
export interface OrganizationMember {
  user_id: number
  joined_at: string
  /** Ключ системної ролі (owner, admin, member); `null` для власної ролі організації */
  role: OrgRole | null
  role_id: number
  role_name: string
  permissions: OrgPermission[]
  user: {
    id: number
    first_name: string | null
    last_name: string
    nickname: string | null
    city_id: number | null
  }
}

/** Відгук волонтера на сторінці організації (OrganizationFeedbackItem) */
export interface OrganizationFeedback {
  id: number
  attendance_id: number
  /** 1–5 */
  rating: number
  comment: string | null
  created_at: string
  /** Лише ім'я з ініціалом прізвища; `null`, якщо автор видалив акаунт */
  author: { name: string } | null
  project: { id: number; title: string }
}

/** GET /api/organizations/{id}/feedbacks (OrganizationFeedbackPage) */
export interface OrganizationFeedbackPage {
  average_rating: number | null
  total: number
  /** Скільки відгуків з кожною оцінкою: ключі "1"…"5" є завжди */
  rating_distribution: Record<string, number>
  items: OrganizationFeedback[]
}

/**
 * Статус заявки (app.models.JoinRequestStatusEnum). `cancelled` буває лише в заявки
 * на проєкт: волонтер відкликав її до початку події
 */
export type JoinRequestStatus =
  'pending' | 'accepted' | 'rejected' | 'cancelled'

/** На що подано заявку (app.models.JoinRequestTargetEnum) */
export type JoinRequestTarget = 'organization' | 'project'

/** Рішення організації щодо заявки (app.schemas.join_requests.JoinRequestReview) */
export type JoinRequestDecision = 'accepted' | 'rejected'

/** Заявка на вступ до організації чи на проєкт (app.schemas.join_requests.JoinRequestRead) */
export interface JoinRequest {
  id: number
  user_id: number
  target: JoinRequestTarget
  organization_id: number
  /** Лише для заявки на проєкт */
  project_id: number | null
  message: string | null
  status: JoinRequestStatus
  reviewed_at: string | null
  created_at: string
}

/** Елемент GET /api/organizations/me/join-requests/page (OrganizationJoinRequestRead) */
export interface OrganizationJoinRequest extends JoinRequest {
  user: {
    id: number
    first_name: string | null
    last_name: string
    nickname: string | null
    city_id: number | null
  }
  /** Хто з учасників організації розглянув заявку; null — заявка ще на розгляді */
  reviewer: {
    id: number
    first_name: string | null
    last_name: string
  } | null
  /** Проєкт заявки на проєкт; null — заявка на вступ до організації */
  project: { id: number; title: string } | null
}

/**
 * Які заявки показати в кабінеті (app.schemas.join_requests.OrganizationJoinRequestsFilter):
 * на розгляді, розглянуті (схвалені й відхилені) або всі
 */
export type OrganizationJoinRequestsFilter = 'pending' | 'processed' | 'all'

/** Порядок заявок за датою подачі (app.schemas.join_requests.JoinRequestsSort) */
export type JoinRequestsSort = 'newest' | 'oldest'

/** Вид заявок у «Вхідних запитах» кабінету: параметр target або всі (без нього) */
export type OrganizationJoinRequestsTarget = JoinRequestTarget | 'all'

/** GET /api/organizations/me/join-requests (OrganizationJoinRequestPage) */
export interface OrganizationJoinRequestPage {
  items: OrganizationJoinRequest[]
  /** Скільки заявок під фільтром і пошуком, для пагінації */
  total: number
  /** Лічильники вкладок для обраного виду заявок, без урахування фільтра й пошуку */
  counts: { pending: number; processed: number }
}

/** Елемент GET /api/users/me/organizations (OrganizationMembership) */
export interface OrganizationMembership {
  id: number
  name: string
  status: OrgStatus
  avatar: OrgAvatar
  /** Ключ вбудованої ролі; null — власна роль організації. Для підпису — role_name */
  role: OrgRole | null
  role_id: number
  role_name: string
  /**
   * Права ролі в порядку бекенду (app.models.OrgPermissionEnum). Перевіряйте доступ за
   * ними, а не за `role`: права адміністратора можна змінити
   */
  permissions: OrgPermission[]
}

/**
 * Аватарка організації (app.models.organization.OrgAvatarEnum): одна з базових іконок, у
 * порядку вибору у формі. truck — іконка організації з макета, її мають ті, хто не обирав іншої
 */
export const ORG_AVATARS = [
  'truck',
  'heart',
  'home',
  'paw',
  'leaf',
  'book',
  'medical',
  'people',
  'shield',
  'box',
] as const
export type OrgAvatar = (typeof ORG_AVATARS)[number]

/** Назва іконки для читачів екрана й підказок у виборі аватарки */
export const ORG_AVATAR_LABELS: Record<OrgAvatar, string> = {
  truck: 'Вантажівка',
  heart: 'Серце',
  home: 'Дім',
  paw: 'Лапа',
  leaf: 'Листок',
  book: 'Книга',
  medical: 'Хрест',
  people: 'Люди',
  shield: 'Щит',
  box: 'Коробка',
}

/** Право учасника в організації (app.models.organization.OrgPermissionEnum) */
export type OrgPermission =
  | 'edit_organization'
  | 'review_requests'
  | 'manage_members'
  | 'assign_roles'
  | 'manage_projects'
  | 'cancel_projects'
  | 'credit_hours'
  | 'leave_reviews'

/** Чи має учасник організації право (без членства — ні) */
export const hasOrgPermission = (
  membership: Pick<OrganizationMembership, 'permissions'> | null | undefined,
  permission: OrgPermission,
) => Boolean(membership?.permissions.includes(permission))

/** Запрошення до організації (app.schemas.organization_invitations.InvitationRead) */
export interface OrganizationInvitation {
  id: number
  organization: { id: number; name: string }
  /** Кого запрошено: без контактів, як і в складі організації */
  user: OrganizationMember['user']
  /** Роль, яку запрошений отримає; `null` — базова «Учасник» */
  role_id: number | null
  role_name: string | null
  status: 'pending' | 'accepted' | 'declined' | 'revoked'
  created_at: string
  responded_at: string | null
}

/** Роль у GET /api/organizations/{id}/roles (OrganizationRoleRead) */
export interface OrganizationRole {
  id: number
  name: string
  /** Ключ вбудованої ролі; `null` — роль, яку створила сама організація */
  system_key: OrgRole | null
  /** Для власника — усі права */
  permissions: OrgPermission[]
  members_count: number
}

/** Волонтер у списку ігнору організації (app.schemas.join_requests.IgnoredUserRead) */
export interface IgnoredUser {
  user: OrganizationJoinRequest['user']
  ignored_by: number | null
  created_at: string
}
