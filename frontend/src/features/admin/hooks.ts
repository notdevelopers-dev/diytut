import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { AUTH_ME_QUERY_KEY } from '@/features/auth/hooks'
import { USER_SCOPED_META } from '@/lib/query-client'
import {
  blockOrganization,
  deleteProject,
  fetchAdminProjects,
  fetchLoginStats,
  fetchOrganizationRequests,
  fetchRecentLogins,
  hideProject,
  removeProjectPhoto,
  reviewOrganizationRequest,
  unblockOrganization,
  unhideProject,
} from './api'
import type {
  FetchAdminProjectsParams,
  FetchOrganizationRequestsParams,
} from './api'
import type { ModerationRevert } from './types'

// Дані адмін-панелі бачить лише адміністратор, тож під час виходу вони
// прибираються з кешу разом з іншими даними користувача (USER_SCOPED_META)

const ORGANIZATION_REQUESTS_QUERY_KEY = ['admin', 'organizations'] as const
const ADMIN_PROJECTS_QUERY_KEY = ['admin', 'projects'] as const

/**
 * Сторінка заявок на створення організацій; пошук і пагінацію виконує бекенд.
 * Поки вантажиться нова сторінка чи пошук, таблиця показує попередні рядки
 */
export const useOrganizationRequests = (
  params: FetchOrganizationRequestsParams,
) =>
  useQuery({
    queryKey: [...ORGANIZATION_REQUESTS_QUERY_KEY, params],
    queryFn: () => fetchOrganizationRequests(params),
    placeholderData: keepPreviousData,
    meta: USER_SCOPED_META,
  })

/** Сторінка проєктів платформи; фільтри, пошук і пагінацію виконує бекенд */
export const useAdminProjects = (params: FetchAdminProjectsParams) =>
  useQuery({
    queryKey: [...ADMIN_PROJECTS_QUERY_KEY, params],
    queryFn: () => fetchAdminProjects(params),
    placeholderData: keepPreviousData,
    meta: USER_SCOPED_META,
  })

/** Рішення адміністратора: id організації чи проєкту й причина (для скасування рішення — може бути порожньою) */
export interface ModerationVariables {
  id: number
  reason: string
}

/** Що секції треба від мутації рішення: запустити її й знати, що вона ще виконується */
export interface ModerationMutation {
  mutateAsync: (variables: ModerationVariables) => Promise<unknown>
  isPending: boolean
}

/** Необов'язковий коментар: порожній не надсилаємо */
const revert = (reason: string): ModerationRevert => ({
  reason: reason || null,
})

/**
 * Рішення адміністратора змінює те, що бачать усі: каталоги, сторінки й вітрину головної,
 * лічильники платформи, кабінет організації. Тож оновлюємо обидва списки адмінки (у
 * проєктах видно статус організації) і публічні кеші. Навіть після помилки: 409 означає,
 * що статус уже змінив інший адміністратор, і список має показати новий.
 */
const useModerationMutation = <TVariables, TData>(
  mutationFn: (variables: TVariables) => Promise<TData>,
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () =>
      Promise.all(
        [
          ORGANIZATION_REQUESTS_QUERY_KEY,
          ADMIN_PROJECTS_QUERY_KEY,
          ['organizations'],
          ['projects'],
          // Вітрина й лічильники головної (['home', 'stats'])
          ['home'],
          AUTH_ME_QUERY_KEY,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
  })
}

export const useApproveOrganization = () =>
  useModerationMutation(({ id }: { id: number }) =>
    reviewOrganizationRequest(id, { decision: 'approved', comment: null }),
  )

/** Відмова: причину організація отримає разом із підказкою виправити дані */
export const useRejectOrganization = () =>
  useModerationMutation(({ id, reason }: ModerationVariables) =>
    reviewOrganizationRequest(id, { decision: 'rejected', comment: reason }),
  )

export const useBlockOrganization = () =>
  useModerationMutation(({ id, reason }: ModerationVariables) =>
    blockOrganization(id, { reason }),
  )

export const useUnblockOrganization = () =>
  useModerationMutation(({ id, reason }: ModerationVariables) =>
    unblockOrganization(id, revert(reason)),
  )

export const useHideProject = () =>
  useModerationMutation(({ id, reason }: ModerationVariables) =>
    hideProject(id, { reason }),
  )

export const useUnhideProject = () =>
  useModerationMutation(({ id, reason }: ModerationVariables) =>
    unhideProject(id, revert(reason)),
  )

export const useDeleteProject = () =>
  useModerationMutation(({ id, reason }: ModerationVariables) =>
    deleteProject(id, { reason }),
  )

export const useRemoveProjectPhoto = () =>
  useModerationMutation(({ id, reason }: ModerationVariables) =>
    removeProjectPhoto(id, { reason }),
  )

/** Статистика входів за період; дати у форматі YYYY-MM-DD, обидві межі включно */
export const useLoginStats = (dateFrom: string, dateTo: string) =>
  useQuery({
    queryKey: ['admin', 'stats', 'logins', { dateFrom, dateTo }],
    queryFn: () => fetchLoginStats(dateFrom, dateTo),
    meta: USER_SCOPED_META,
  })

/** Сторінка останніх успішних входів */
export const useRecentLogins = (limit: number, offset: number) =>
  useQuery({
    queryKey: ['admin', 'logins', { limit, offset }],
    queryFn: () => fetchRecentLogins({ limit, offset }),
    placeholderData: keepPreviousData,
    meta: USER_SCOPED_META,
  })
