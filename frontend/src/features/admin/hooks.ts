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
import type {
  ModerationRequest,
  ModerationRevert,
  OrganizationReview,
} from './types'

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

/**
 * Схвалити чи відхилити заявку. Рішення змінює статус організації, тож оновлюємо
 * список заявок, кеші організацій (каталог, профілі) і /auth/me, де є організація
 * користувача. Навіть після помилки: 409 означає, що заявку вже розглянув інший
 * адміністратор, і список має показати її новий статус.
 */
export const useReviewOrganizationRequest = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, review }: { id: number; review: OrganizationReview }) =>
      reviewOrganizationRequest(id, review),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: ORGANIZATION_REQUESTS_QUERY_KEY,
        }),
        queryClient.invalidateQueries({ queryKey: ['organizations'] }),
        queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY }),
      ]),
  })
}

/** Сторінка проєктів платформи; фільтри, пошук і пагінацію виконує бекенд */
export const useAdminProjects = (params: FetchAdminProjectsParams) =>
  useQuery({
    queryKey: [...ADMIN_PROJECTS_QUERY_KEY, params],
    queryFn: () => fetchAdminProjects(params),
    placeholderData: keepPreviousData,
    meta: USER_SCOPED_META,
  })

/**
 * Рішення модерації змінює те, що бачать усі: каталоги й сторінки організацій і проєктів,
 * кабінет організації. Тож оновлюємо обидва списки адмінки (у проєктах видно статус
 * організації) і публічні кеші. Навіть після помилки: 409 означає, що статус уже змінив
 * інший адміністратор, і список має показати новий.
 */
const useModerationMutation = <TVariables, TData>(
  mutationFn: (variables: TVariables) => Promise<TData>,
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: ORGANIZATION_REQUESTS_QUERY_KEY,
        }),
        queryClient.invalidateQueries({ queryKey: ADMIN_PROJECTS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ['organizations'] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY }),
      ]),
  })
}

export const useBlockOrganization = () =>
  useModerationMutation(
    ({ id, body }: { id: number; body: ModerationRequest }) =>
      blockOrganization(id, body),
  )

export const useUnblockOrganization = () =>
  useModerationMutation(
    ({ id, body }: { id: number; body: ModerationRevert }) =>
      unblockOrganization(id, body),
  )

export const useHideProject = () =>
  useModerationMutation(
    ({ id, body }: { id: number; body: ModerationRequest }) =>
      hideProject(id, body),
  )

export const useUnhideProject = () =>
  useModerationMutation(
    ({ id, body }: { id: number; body: ModerationRevert }) =>
      unhideProject(id, body),
  )

export const useDeleteProject = () =>
  useModerationMutation(
    ({ id, body }: { id: number; body: ModerationRequest }) =>
      deleteProject(id, body),
  )

export const useRemoveProjectPhoto = () =>
  useModerationMutation(
    ({ id, body }: { id: number; body: ModerationRequest }) =>
      removeProjectPhoto(id, body),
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
