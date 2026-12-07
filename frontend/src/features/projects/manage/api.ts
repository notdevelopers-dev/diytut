import { apiClient } from '@/lib/api-client'
import type { ProjectDetail } from '@/types/project'
import type { ProjectPayload } from '../api'

/** Тіло PATCH /projects/{id}: лише змінені поля */
export type ProjectUpdatePayload = Partial<
  Omit<ProjectPayload, 'status' | 'organization_id'>
>

export const updateProject = async (
  projectId: number,
  payload: ProjectUpdatePayload,
): Promise<ProjectDetail> => {
  const { data } = await apiClient.patch<ProjectDetail>(
    `/projects/${projectId}`,
    payload,
  )
  return data
}

/** Скасування опублікованого проєкту; причину бачать волонтери */
export const cancelProject = async (
  projectId: number,
  reason: string,
): Promise<ProjectDetail> => {
  const { data } = await apiClient.post<ProjectDetail>(
    `/projects/${projectId}/cancel`,
    { reason },
  )
  return data
}
