import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  fetchIgnoredUsers,
  fetchProjectDetail,
  fetchProjectJoinRequests,
  reviewJoinRequest,
  unignoreUser,
} from './api'
import type { ModerationStatus } from './api'

const isValidId = (id: number) => Number.isInteger(id) && id > 0

export const useProjectDetail = (projectId: number) =>
  useQuery({
    queryKey: ['projects', 'detail', projectId],
    queryFn: () => fetchProjectDetail(projectId),
    enabled: isValidId(projectId),
    retry: false,
  })

export const useProjectJoinRequests = (
  projectId: number,
  status: ModerationStatus,
  enabled: boolean,
) =>
  useQuery({
    queryKey: ['projects', 'join-requests', projectId, status],
    queryFn: () => fetchProjectJoinRequests(projectId, status),
    enabled: enabled && isValidId(projectId),
    retry: false,
  })

/** Прийняти або відхилити заявку; після будь-якого результату оновлюємо дані */
export const useReviewJoinRequest = (projectId: number) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: reviewJoinRequest,
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: ['projects', 'detail', projectId],
      })
      void queryClient.invalidateQueries({
        queryKey: ['projects', 'join-requests', projectId],
      })
      void queryClient.invalidateQueries({
        queryKey: ['organizations', 'ignored-users'],
      })
    },
  })
}

export const useIgnoredUsers = (
  organizationId: number | undefined,
  enabled: boolean,
) =>
  useQuery({
    queryKey: ['organizations', 'ignored-users', organizationId],
    queryFn: () => fetchIgnoredUsers(organizationId as number),
    enabled: enabled && Boolean(organizationId),
    retry: false,
  })

export const useUnignoreUser = (organizationId: number | undefined) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (userId: number) =>
      unignoreUser(userId, organizationId as number),
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: ['organizations', 'ignored-users'],
      })
    },
  })
}
