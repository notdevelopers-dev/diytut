import { useMutation, useQueryClient } from '@tanstack/react-query'
import { cancelProject, updateProject } from './api'
import type { ProjectUpdatePayload } from './api'

const useRefreshProjects = () => {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['projects'] })
    void queryClient.invalidateQueries({ queryKey: ['organizations'] })
  }
}

export const useUpdateProject = (projectId: number) => {
  const refresh = useRefreshProjects()
  return useMutation({
    mutationFn: (payload: ProjectUpdatePayload) =>
      updateProject(projectId, payload),
    onSuccess: refresh,
  })
}

export const useCancelProject = (projectId: number) => {
  const refresh = useRefreshProjects()
  return useMutation({
    mutationFn: (reason: string) => cancelProject(projectId, reason),
    onSuccess: refresh,
  })
}
