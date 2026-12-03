import { apiClient } from '@/lib/api-client'
import type { JoinRequest } from '@/types/organization'
import type { ExperienceLevel, Project } from '@/types/project'

/** GET /projects/{id} для організатора: проєкт разом із кількістю зайнятих місць */
export interface ProjectDetail extends Project {
  accepted_count: number
}

export type ModerationStatus = 'pending' | 'accepted' | 'rejected'

export interface ProjectApplicant {
  id: number
  first_name: string | null
  last_name: string
  nickname: string | null
  city_id: number | null
}

/** Елемент GET /projects/{id}/join-requests (ProjectJoinRequestRead) */
export interface ProjectJoinRequestItem extends JoinRequest {
  user: ProjectApplicant & {
    /** Decimal на бекенді приходить рядком, напр. "12.50" */
    confirmed_hours: string
    experience_level: ExperienceLevel
  }
}

/** Елемент GET /organizations/me/ignored-users (IgnoredUserRead) */
export interface IgnoredUser {
  user: ProjectApplicant
  ignored_by: number | null
  created_at: string
}

/** Максимум записів за один запит (ліміт бекенду) */
export const MODERATION_LIMIT = 100

export const fetchProjectDetail = async (
  projectId: number,
): Promise<ProjectDetail> => {
  const { data } = await apiClient.get<ProjectDetail>(`/projects/${projectId}`)
  return data
}

export const fetchProjectJoinRequests = async (
  projectId: number,
  status: ModerationStatus,
): Promise<ProjectJoinRequestItem[]> => {
  const { data } = await apiClient.get<ProjectJoinRequestItem[]>(
    `/projects/${projectId}/join-requests`,
    { params: { status, limit: MODERATION_LIMIT } },
  )
  return data
}

export interface ReviewPayload {
  requestId: number
  status: 'accepted' | 'rejected'
  /** Лише разом із відхиленням: волонтер більше не зможе подавати заявки */
  ignore?: boolean
}

export const reviewJoinRequest = async ({
  requestId,
  status,
  ignore,
}: ReviewPayload): Promise<void> => {
  await apiClient.patch(`/join-requests/${requestId}`, {
    status,
    ignore: Boolean(ignore),
  })
}

export const fetchIgnoredUsers = async (
  organizationId: number,
): Promise<IgnoredUser[]> => {
  const { data } = await apiClient.get<IgnoredUser[]>(
    '/organizations/me/ignored-users',
    { params: { organization_id: organizationId, limit: MODERATION_LIMIT } },
  )
  return data
}

export const unignoreUser = async (
  userId: number,
  organizationId: number,
): Promise<void> => {
  await apiClient.delete(`/organizations/me/ignored-users/${userId}`, {
    params: { organization_id: organizationId },
  })
}
