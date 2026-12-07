import { useMutation, useQueryClient } from '@tanstack/react-query'
import { cancelProject } from './api'

/** Скасувати проєкт; оновлює проєкти й дані організацій (кабінет) */
export const useCancelProject = (projectId: number) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (reason: string) => cancelProject(projectId, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      void queryClient.invalidateQueries({ queryKey: ['organizations'] })
    },
  })
}
