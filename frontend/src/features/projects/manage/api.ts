import { apiClient } from '@/lib/api-client'
import type { ProjectDetail } from '@/types/project'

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
