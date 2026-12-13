import { apiClient } from '@/lib/api-client'
import { getErrorStatus } from '@/lib/errors'
import type { Page } from '@/types/common'
import type { Project, ProjectStatus } from '@/types/project'
import type {
  OrganizationInvitation,
  JoinRequest,
  IgnoredUser,
  JoinRequestDecision,
  OrganizationDetail,
  OrganizationFeedbackPage,
  OrganizationListItem,
  OrganizationMember,
  OrganizationJoinRequestPage,
  OrganizationJoinRequestsFilter,
  OrganizationJoinRequestsTarget,
  JoinRequestsSort,
  OrganizationRole,
  OrgAvatar,
  OrgPermission,
  OrganizationMembership,
} from '@/types/organization'

export interface FetchOrganizationsParams {
  city_id?: number | null
  /** Пошук за назвою й описом (без урахування регістру) */
  search?: string
  limit?: number
  offset?: number
}

/** Каталог: схвалені організації, нові першими, і їх кількість під фільтрами. */
export const fetchOrganizations = async (
  params?: FetchOrganizationsParams,
): Promise<Page<OrganizationListItem>> => {
  const { data } = await apiClient.get<Page<OrganizationListItem>>(
    '/organizations',
    {
      params: {
        ...(params?.city_id ? { city_id: params.city_id } : {}),
        ...(params?.search ? { search: params.search } : {}),
        ...(params?.limit ? { limit: params.limit } : {}),
        ...(params?.offset ? { offset: params.offset } : {}),
      },
    },
  )
  return data
}

/** Тіло POST /organizations (app.schemas.organizations.OrganizationCreate) */
export interface OrganizationPayload {
  name: string
  email: string
  phone: string
  city_id: number
  description: string
  edrpou: string | null
  /** Сайт і соцмережі допомагають адміністратору перевірити організацію (до 5 посилань) */
  website: string | null
  social_links: string[]
  avatar: OrgAvatar
}

/**
 * Тіло PATCH /organizations/me. Назву й ЄДРПОУ перевіряє адміністратор: змінити їх можна
 * лише у відхиленої організації, перед повторною подачею (інакше 422 field_locked)
 */
export interface OrganizationUpdatePayload {
  name?: string
  edrpou?: string | null
  email: string
  phone: string
  city_id: number
  description: string | null
  website: string | null
  social_links: string[]
  /** Аватарку адміністратор не перевіряє: її можна змінити в будь-якому статусі */
  avatar: OrgAvatar
}

/** Профіль власної організації з GET /organizations/me */
export interface MyOrganization {
  id: number
  name: string
  email: string
  phone: string
  city_id: number
  description: string | null
  edrpou: string | null
  website: string | null
  social_links: string[]
  avatar: OrgAvatar
  status: string
  role: string
  /** Причина блокування адміністратором; `null`, якщо не заблоковано */
  blocked_reason: string | null
  /** Причина відхилення заявки; лише поки організацію відхилено */
  rejection_reason: string | null
}

/**
 * Профіль організації користувача разом з його роллю. organization_id обирає одну
 * з кількох; без нього бекенд бере організацію за замовчуванням.
 */
export const fetchMyOrganization = async (
  organizationId?: number,
): Promise<MyOrganization> => {
  const { data } = await apiClient.get<MyOrganization>('/organizations/me', {
    params: organizationId ? { organization_id: organizationId } : undefined,
  })
  return data
}

/** Нова організація (статус pending); користувач стає її власником */
export const createOrganization = async (
  payload: OrganizationPayload,
): Promise<{ id: number }> => {
  const { data } = await apiClient.post<{ id: number }>(
    '/organizations',
    payload,
  )
  return data
}

/**
 * Чернетка заявки на створення організації (GET /organizations/drafts/{id}). Обов'язкова
 * лише назва; решта — те, що встигли заповнити
 */
export interface OrganizationDraft {
  id: number
  name: string
  email: string | null
  phone: string | null
  city_id: number | null
  description: string | null
  edrpou: string | null
  website: string | null
  social_links: string[]
  avatar: OrgAvatar
  created_at: string
  updated_at: string
}

/**
 * Тіло POST і PATCH /organizations/drafts: усі поля разом, null — не заповнено. Заповнені
 * бекенд перевіряє одразу, повноту — під час подачі
 */
export interface OrganizationDraftPayload {
  name: string
  email: string | null
  phone: string | null
  city_id: number | null
  description: string | null
  edrpou: string | null
  website: string | null
  social_links: string[]
  /** Обрана аватарка; подача передає її організації */
  avatar: OrgAvatar
}

export const ORGANIZATION_DRAFTS_PAGE_SIZE = 20

/** Чернетки користувача, останні змінені першими */
export const fetchOrganizationDrafts = async (): Promise<
  Page<OrganizationDraft>
> => {
  const { data } = await apiClient.get<Page<OrganizationDraft>>(
    '/organizations/drafts',
    { params: { limit: ORGANIZATION_DRAFTS_PAGE_SIZE } },
  )
  return data
}

export const fetchOrganizationDraft = async (
  draftId: number,
): Promise<OrganizationDraft> => {
  const { data } = await apiClient.get<OrganizationDraft>(
    `/organizations/drafts/${draftId}`,
  )
  return data
}

export const createOrganizationDraft = async (
  payload: OrganizationDraftPayload,
): Promise<OrganizationDraft> => {
  const { data } = await apiClient.post<OrganizationDraft>(
    '/organizations/drafts',
    payload,
  )
  return data
}

export const updateOrganizationDraft = async (
  draftId: number,
  payload: OrganizationDraftPayload,
): Promise<OrganizationDraft> => {
  const { data } = await apiClient.patch<OrganizationDraft>(
    `/organizations/drafts/${draftId}`,
    payload,
  )
  return data
}

export const deleteOrganizationDraft = async (
  draftId: number,
): Promise<void> => {
  await apiClient.delete(`/organizations/drafts/${draftId}`)
}

/**
 * Подати чернетку на перевірку: бекенд перевіряє збережене так само, як POST /organizations,
 * створює організацію й видаляє чернетку. Бракує полів — 422 з помилками за полями
 */
export const submitOrganizationDraft = async (
  draftId: number,
): Promise<{ id: number }> => {
  const { data } = await apiClient.post<{ id: number }>(
    `/organizations/drafts/${draftId}/submit`,
  )
  return data
}

export const updateMyOrganization = async (
  payload: OrganizationUpdatePayload,
  organizationId?: number,
) => {
  await apiClient.patch('/organizations/me', payload, {
    params: organizationId ? { organization_id: organizationId } : undefined,
  })
}

/** Публічна сторінка схваленої організації разом з її опублікованими проєктами */
export const fetchOrganization = async (
  organizationId: number,
): Promise<OrganizationDetail> => {
  const { data } = await apiClient.get<OrganizationDetail>(
    `/organizations/${organizationId}`,
  )
  return data
}

/** Скільки учасників організації за раз (ліміт бекенду — 100) */
export const ORGANIZATION_MEMBERS_PAGE_SIZE = 20

/**
 * Учасники організації для будь-якого її учасника: давніші першими, з роллю й датою
 * вступу, без контактів; search шукає за ім'ям, прізвищем і нікнеймом
 */
export const fetchOrganizationMembers = async (
  organizationId: number,
  search: string,
  offset: number,
): Promise<Page<OrganizationMember>> => {
  const { data } = await apiClient.get<Page<OrganizationMember>>(
    `/organizations/${organizationId}/members`,
    {
      params: {
        ...(search ? { search } : {}),
        limit: ORGANIZATION_MEMBERS_PAGE_SIZE,
        offset,
      },
    },
  )
  return data
}

/** Скільки відгуків про організацію показувати за раз */
export const ORGANIZATION_FEEDBACKS_PAGE_SIZE = 5

/**
 * Відгуки волонтерів про проєкти схваленої організації, нові першими, разом із
 * середньою оцінкою й розподілом оцінок (публічно, без входу)
 */
export const fetchOrganizationFeedbacks = async (
  organizationId: number,
  offset: number,
): Promise<OrganizationFeedbackPage> => {
  const { data } = await apiClient.get<OrganizationFeedbackPage>(
    `/organizations/${organizationId}/feedbacks`,
    { params: { limit: ORGANIZATION_FEEDBACKS_PAGE_SIZE, offset } },
  )
  return data
}

/** Усі організації, учасником яких є поточний користувач */
export const fetchMyOrganizations = async (): Promise<
  OrganizationMembership[]
> => {
  const { data } = await apiClient.get<OrganizationMembership[]>(
    '/users/me/organizations',
  )
  return data
}

/** Остання заявка користувача до організації; `null`, якщо заявок ще не було (404) */
export const fetchMyJoinRequest = async (
  organizationId: number,
): Promise<JoinRequest | null> => {
  try {
    const { data } = await apiClient.get<JoinRequest>(
      `/organizations/${organizationId}/my-request-status`,
    )
    return data
  } catch (err: unknown) {
    if (getErrorStatus(err) === 404) return null
    throw err
  }
}

/** Заявка на вступ; супровідний лист необов'язковий (до 1000 символів) */
export const createJoinRequest = async (
  organizationId: number,
  message: string,
): Promise<JoinRequest> => {
  const { data } = await apiClient.post<JoinRequest>(
    `/organizations/${organizationId}/join-requests`,
    { message: message.trim() || null },
  )
  return data
}

/** Заявок на сторінці «Вхідних запитів» кабінету */
export const INCOMING_REQUESTS_PAGE_SIZE = 10

export interface IncomingJoinRequestsParams {
  status: OrganizationJoinRequestsFilter
  /** Заявки на вступ, на проєкти організації чи обидва види */
  target: OrganizationJoinRequestsTarget
  /** Пошук за ім'ям, нікнеймом волонтера чи текстом заявки; порожній — без пошуку */
  search: string
  sort: JoinRequestsSort
  offset: number
}

/**
 * Заявки на вступ до організації й на її проєкти для кабінету (доступно з правом review_requests):
 * сторінка під фільтром, total для пагінації й лічильники вкладок. Фільтр, пошук і
 * пагінація — на бекенді. Розглянуті заявки впорядковані за датою рішення, решта — за
 * датою подачі. organization_id — бо користувач може бути в кількох організаціях.
 */
export const fetchIncomingJoinRequests = async (
  organizationId: number,
  { status, target, search, sort, offset }: IncomingJoinRequestsParams,
): Promise<OrganizationJoinRequestPage> => {
  const { data } = await apiClient.get<OrganizationJoinRequestPage>(
    '/organizations/me/join-requests/page',
    {
      params: {
        organization_id: organizationId,
        status,
        target: target === 'all' ? undefined : target,
        search: search || undefined,
        sort,
        limit: INCOMING_REQUESTS_PAGE_SIZE,
        offset,
      },
    },
  )
  return data
}

/**
 * Рішення щодо заявки на вступ (PATCH /api/join-requests/{id}). Після схвалення
 * бекенд додає волонтера до організації з роллю member і надсилає йому сповіщення.
 */
export const reviewJoinRequest = async (
  joinRequestId: number,
  status: JoinRequestDecision,
  /** Лише разом із відхиленням заявки на проєкт: волонтер потрапляє в ігнор */
  ignore = false,
): Promise<JoinRequest> => {
  const { data } = await apiClient.patch<JoinRequest>(
    `/join-requests/${joinRequestId}`,
    ignore ? { status, ignore } : { status },
  )
  return data
}

export const IGNORED_USERS_PAGE_SIZE = 20

/**
 * Волонтери, яких організація ігнорує (заявок на її проєкти вони не подають), свіжіші
 * першими, і скільки їх усього під пошуком. Пошук (ім'я, нікнейм) — на бекенді.
 */
export const fetchIgnoredUsers = async (
  organizationId: number,
  { offset = 0, search = '' }: { offset?: number; search?: string } = {},
): Promise<Page<IgnoredUser>> => {
  const { data } = await apiClient.get<Page<IgnoredUser>>(
    '/organizations/me/ignored-users/page',
    {
      params: {
        organization_id: organizationId,
        ...(search ? { search } : {}),
        limit: IGNORED_USERS_PAGE_SIZE,
        offset,
      },
    },
  )
  return data
}

/** Зняти ігнор: волонтер знову може подавати заявки на проєкти організації */
export const unignoreUser = async (
  organizationId: number,
  userId: number,
): Promise<void> => {
  await apiClient.delete(`/organizations/me/ignored-users/${userId}`, {
    params: { organization_id: organizationId },
  })
}

/** Скільки проєктів кабінету за раз (ліміт бекенду — 100) */
export const ORGANIZATION_PROJECTS_PAGE_SIZE = 20

/**
 * Усі проєкти організації для кабінету: чернетки, опубліковані, завершені, скасовані й
 * приховані, нові першими за часом створення. status звужує до одного статусу. Доступно
 * будь-якому учаснику організації, і для несхваленої теж (чернетки)
 */
export const fetchMyOrganizationProjects = async (
  organizationId: number,
  status: ProjectStatus | null,
  search: string,
  offset: number,
): Promise<Page<Project>> => {
  const { data } = await apiClient.get<Page<Project>>(
    '/organizations/me/projects',
    {
      params: {
        organization_id: organizationId,
        ...(status ? { status } : {}),
        // Пошук за назвою — у SQL: список довантажується сторінками
        ...(search ? { search } : {}),
        limit: ORGANIZATION_PROJECTS_PAGE_SIZE,
        offset,
      },
    },
  )
  return data
}

/** Ролі організації для будь-якого її учасника: вбудовані спершу, з кількістю учасників */
export const fetchOrganizationRoles = async (
  organizationId: number,
): Promise<OrganizationRole[]> => {
  const { data } = await apiClient.get<OrganizationRole[]>(
    `/organizations/${organizationId}/roles`,
  )
  return data
}

export interface OrganizationRoleInput {
  name: string
  permissions: OrgPermission[]
}

/** Створити власну роль (право assign_roles; до 20 на організацію) */
export const createOrganizationRole = async (
  organizationId: number,
  role: OrganizationRoleInput,
): Promise<OrganizationRole> => {
  const { data } = await apiClient.post<OrganizationRole>(
    `/organizations/${organizationId}/roles`,
    role,
  )
  return data
}

/** Змінити назву й права ролі; роль власника не змінюється (403) */
export const updateOrganizationRole = async (
  organizationId: number,
  roleId: number,
  role: Partial<OrganizationRoleInput>,
): Promise<OrganizationRole> => {
  const { data } = await apiClient.patch<OrganizationRole>(
    `/organizations/${organizationId}/roles/${roleId}`,
    role,
  )
  return data
}

/** Видалити власну роль: її учасники отримують роль «Учасник» */
export const deleteOrganizationRole = async (
  organizationId: number,
  roleId: number,
): Promise<void> => {
  await apiClient.delete(`/organizations/${organizationId}/roles/${roleId}`)
}

/** Призначити учаснику роль; роль власника не призначається й не змінюється */
export const assignMemberRole = async (
  organizationId: number,
  userId: number,
  roleId: number,
): Promise<void> => {
  await apiClient.patch(`/organizations/${organizationId}/members/${userId}`, {
    role_id: roleId,
  })
}

/** Передати власність учаснику (лише власник); сам власник стає адміністратором */
export const transferOrganizationOwnership = async (
  organizationId: number,
  userId: number,
): Promise<void> => {
  await apiClient.post(`/organizations/${organizationId}/transfer-ownership`, {
    user_id: userId,
  })
}

/** Видалити учасника з організації (право manage_members; власника — не можна) */
export const removeOrganizationMember = async (
  organizationId: number,
  userId: number,
): Promise<void> => {
  await apiClient.delete(`/organizations/${organizationId}/members/${userId}`)
}

/** Вийти з організації самому; власник вийти не може (403) */
export const leaveOrganization = async (
  organizationId: number,
): Promise<void> => {
  await apiClient.post(`/organizations/${organizationId}/leave`)
}
/**
 * Повторно подати відхилену організацію на перевірку: rejected → pending. Лише власник
 * (інакше 403 not_organization_owner) і лише відхилену (інакше 409)
 */
export const resubmitOrganization = async (
  organizationId: number,
): Promise<MyOrganization> => {
  const { data } = await apiClient.post<MyOrganization>(
    `/organizations/${organizationId}/resubmit`,
  )
  return data
}

/**
 * Видалити відхилену організацію назавжди (issue #130) разом із чернетками проєктів.
 * Лише власник (інакше 403 not_organization_owner) і лише відхилену (інакше 409
 * organization_not_rejected)
 */
export const deleteOrganization = async (
  organizationId: number,
): Promise<void> => {
  await apiClient.delete(`/organizations/${organizationId}`)
}

export const ORGANIZATION_INVITATIONS_PAGE_SIZE = 20

/** Запросити зареєстрованого користувача за поштою чи нікнеймом; без roleId — «Учасник» */
export const createOrganizationInvitation = async (
  organizationId: number,
  login: string,
  roleId: number | null,
): Promise<OrganizationInvitation> => {
  const { data } = await apiClient.post<OrganizationInvitation>(
    `/organizations/${organizationId}/invitations`,
    { login, ...(roleId !== null ? { role_id: roleId } : {}) },
  )
  return data
}

/** Запрошення організації, на які ще не відповіли (право manage_members) */
export const fetchOrganizationInvitations = async (
  organizationId: number,
  offset: number,
): Promise<Page<OrganizationInvitation>> => {
  const { data } = await apiClient.get<Page<OrganizationInvitation>>(
    `/organizations/${organizationId}/invitations`,
    { params: { limit: ORGANIZATION_INVITATIONS_PAGE_SIZE, offset } },
  )
  return data
}

export const revokeOrganizationInvitation = async (
  organizationId: number,
  invitationId: number,
): Promise<void> => {
  await apiClient.delete(
    `/organizations/${organizationId}/invitations/${invitationId}`,
  )
}

/** Запрошення поточного користувача до цієї організації, на яке він ще не відповів */
export const fetchMyInvitation = async (
  organizationId: number,
): Promise<OrganizationInvitation | null> => {
  const { data } = await apiClient.get<Page<OrganizationInvitation>>(
    '/users/me/invitations',
    { params: { organization_id: organizationId, limit: 1 } },
  )
  return data.items[0] ?? null
}

export const answerInvitation = async (
  invitationId: number,
  status: 'accepted' | 'declined',
): Promise<OrganizationInvitation> => {
  const { data } = await apiClient.patch<OrganizationInvitation>(
    `/invitations/${invitationId}`,
    { status },
  )
  return data
}
