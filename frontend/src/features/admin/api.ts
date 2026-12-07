import { apiClient } from '@/lib/api-client'
import type { OrgStatus } from '@/types/common'
import type {
  AdminProject,
  AdminProjectPage,
  AdminProjectStatus,
  LoginEventPage,
  LoginStats,
  ModerationRequest,
  ModerationRevert,
  OrganizationRequest,
  OrganizationRequestPage,
  OrganizationReview,
} from './types'

export interface FetchOrganizationRequestsParams {
  /** Без статусу бекенд повертає заявки з будь-яким статусом */
  status?: OrgStatus
  /** Частина назви або ЄДРПОУ; порожній рядок бекенд ігнорує */
  search?: string
  limit?: number
  offset?: number
}

export const fetchOrganizationRequests = async (
  params: FetchOrganizationRequestsParams = {},
): Promise<OrganizationRequestPage> => {
  const { data } = await apiClient.get<OrganizationRequestPage>(
    '/admin/organizations',
    { params },
  )
  return data
}

export const reviewOrganizationRequest = async (
  id: number,
  review: OrganizationReview,
): Promise<OrganizationRequest> => {
  const { data } = await apiClient.post<OrganizationRequest>(
    `/admin/organizations/${id}/review`,
    review,
  )
  return data
}

/** approved → blocked: проєкти організації зникають із каталогу, власник отримує причину */
export const blockOrganization = async (
  id: number,
  body: ModerationRequest,
): Promise<OrganizationRequest> => {
  const { data } = await apiClient.post<OrganizationRequest>(
    `/admin/organizations/${id}/block`,
    body,
  )
  return data
}

/** blocked → approved; коментар необов'язковий */
export const unblockOrganization = async (
  id: number,
  body: ModerationRevert,
): Promise<OrganizationRequest> => {
  const { data } = await apiClient.post<OrganizationRequest>(
    `/admin/organizations/${id}/unblock`,
    body,
  )
  return data
}

export interface FetchAdminProjectsParams {
  /** Без статусу — проєкти з будь-яким статусом, зокрема чернетки й приховані */
  status?: AdminProjectStatus
  organization_id?: number
  /** Частина назви; порожній рядок бекенд ігнорує */
  search?: string
  limit?: number
  offset?: number
}

/** Усі проєкти платформи, нові першими */
export const fetchAdminProjects = async (
  params: FetchAdminProjectsParams = {},
): Promise<AdminProjectPage> => {
  const { data } = await apiClient.get<AdminProjectPage>('/admin/projects', {
    params,
  })
  return data
}

/** published → hidden: проєкт зникає з публічних місць, організація не може його змінювати */
export const hideProject = async (
  id: number,
  body: ModerationRequest,
): Promise<AdminProject> => {
  const { data } = await apiClient.post<AdminProject>(
    `/admin/projects/${id}/hide`,
    body,
  )
  return data
}

/** hidden → published; коментар необов'язковий */
export const unhideProject = async (
  id: number,
  body: ModerationRevert,
): Promise<AdminProject> => {
  const { data } = await apiClient.post<AdminProject>(
    `/admin/projects/${id}/unhide`,
    body,
  )
  return data
}

/** Видаляє проєкт назавжди разом із заявками, участю й відгуками; причина — у тілі DELETE */
export const deleteProject = async (
  id: number,
  body: ModerationRequest,
): Promise<void> => {
  await apiClient.delete(`/admin/projects/${id}`, { data: body })
}

/** Прибирає обкладинку проєкту; причина — у тілі DELETE */
export const removeProjectPhoto = async (
  id: number,
  body: ModerationRequest,
): Promise<AdminProject> => {
  const { data } = await apiClient.delete<AdminProject>(
    `/admin/projects/${id}/photo`,
    { data: body },
  )
  return data
}

/** Дати у форматі YYYY-MM-DD, обидві межі включно */
export const fetchLoginStats = async (
  dateFrom: string,
  dateTo: string,
): Promise<LoginStats> => {
  const { data } = await apiClient.get<LoginStats>('/admin/stats/logins', {
    params: { date_from: dateFrom, date_to: dateTo },
  })
  return data
}

/** Останні успішні входи, свіжіші першими */
export const fetchRecentLogins = async (params: {
  limit: number
  offset: number
}): Promise<LoginEventPage> => {
  const { data } = await apiClient.get<LoginEventPage>(
    '/admin/stats/logins/recent',
    {
      params,
    },
  )
  return data
}
