import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { AUTH_ME_QUERY_KEY } from '@/features/auth/hooks'
import { USER_SCOPED_META } from '@/lib/query-client'
import type { OrganizationRoleInput } from './api'
import { uniqueBy } from '@/lib/unique'
import type {
  JoinRequestDecision,
  OrganizationJoinRequest,
} from '@/types/organization'
import type { ProjectStatus } from '@/types/project'
import {
  assignMemberRole,
  createJoinRequest,
  createOrganizationRole,
  deleteOrganization,
  deleteOrganizationRole,
  fetchOrganizationRoles,
  leaveOrganization,
  removeOrganizationMember,
  updateOrganizationRole,
  createOrganization,
  fetchIncomingJoinRequests,
  fetchMyJoinRequest,
  fetchMyOrganization,
  fetchMyOrganizationProjects,
  fetchMyOrganizations,
  ORGANIZATION_PROJECTS_PAGE_SIZE,
  fetchOrganization,
  fetchOrganizationFeedbacks,
  fetchOrganizationMembers,
  fetchOrganizations,
  ORGANIZATION_MEMBERS_PAGE_SIZE,
  ORGANIZATION_FEEDBACKS_PAGE_SIZE,
  fetchIgnoredUsers,
  resubmitOrganization,
  reviewJoinRequest,
  unignoreUser,
  updateMyOrganization,
} from './api'

export const ORGANIZATIONS_PAGE_SIZE = 12

export interface OrganizationFilters {
  cityId: number | null
  /** Текст пошуку за назвою й описом; порожній — без пошуку */
  search?: string
}

/**
 * Каталог із кнопкою «Показати ще»: фільтри й зсув виконує бекенд (city_id, search,
 * limit, offset). Довантажувати є що, поки показано менше, ніж total.
 */
export const useOrganizations = (
  { cityId, search = '' }: OrganizationFilters,
  pageSize = ORGANIZATIONS_PAGE_SIZE,
) =>
  useInfiniteQuery({
    queryKey: ['organizations', 'list', { cityId, search, pageSize }],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchOrganizations({
        city_id: cityId,
        search,
        limit: pageSize,
        offset: pageParam,
      }),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + pageSize < lastPage.total
        ? lastOffset + pageSize
        : undefined,
    // Поки йде запит за новими фільтрами, лишаємо попередні картки замість заглушок
    placeholderData: keepPreviousData,
    select: (data) => ({
      items: data.pages.flatMap((page) => page.items),
      total: data.pages.at(-1)?.total ?? 0,
    }),
  })

export const MY_ORGANIZATION_QUERY_KEY = ['organizations', 'me'] as const

/**
 * Профіль однієї з організацій користувача (активної, SCRUM-158); `enabled=false`,
 * якщо організації в користувача немає.
 */
export const useMyOrganization = (enabled = true, organizationId?: number) =>
  useQuery({
    queryKey: [...MY_ORGANIZATION_QUERY_KEY, organizationId ?? 'default'],
    queryFn: () => fetchMyOrganization(organizationId),
    enabled,
    meta: USER_SCOPED_META,
  })

/** Після створення чи зміни організація приходить у /auth/me: скидаємо його кеш. */
const useInvalidateOrganizationData = () => {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['organizations'] }),
      queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY }),
    ])
  }
}

export const useCreateOrganization = () => {
  const invalidate = useInvalidateOrganizationData()
  return useMutation({
    mutationFn: createOrganization,
    onSuccess: invalidate,
  })
}

export const useUpdateOrganization = (organizationId?: number) => {
  const invalidate = useInvalidateOrganizationData()
  return useMutation({
    mutationFn: (payload: Parameters<typeof updateMyOrganization>[0]) =>
      updateMyOrganization(payload, organizationId),
    onSuccess: invalidate,
  })
}

/** Повторна подача відхиленої організації: після неї статус знову pending */
export const useResubmitOrganization = () => {
  const invalidate = useInvalidateOrganizationData()
  return useMutation({
    mutationFn: resubmitOrganization,
    onSettled: invalidate,
  })
}

/** Публічна сторінка організації /organizations/:id */
export const useOrganization = (organizationId: number) =>
  useQuery({
    queryKey: ['organizations', 'detail', organizationId],
    queryFn: () => fetchOrganization(organizationId),
    enabled: Number.isInteger(organizationId) && organizationId > 0,
    // 404 (немає або не схвалена) не має сенсу повторювати
    retry: false,
    // Учасникам бекенд віддає точні час і адресу проєктів (R-22)
    meta: USER_SCOPED_META,
  })

/** Учасники організації з пошуком і «Показати ще» (пошук і зсув виконує бекенд) */
export const useOrganizationMembers = (
  organizationId: number | undefined,
  search: string,
) =>
  useInfiniteQuery({
    queryKey: ['organizations', 'members', organizationId, search],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchOrganizationMembers(organizationId!, search, pageParam),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + ORGANIZATION_MEMBERS_PAGE_SIZE < lastPage.total
        ? lastOffset + ORGANIZATION_MEMBERS_PAGE_SIZE
        : undefined,
    enabled: Boolean(organizationId),
    // Поки йде новий пошук, лишаємо попередній список
    placeholderData: keepPreviousData,
    meta: USER_SCOPED_META,
    select: (data) => ({
      items: data.pages.flatMap((page) => page.items),
      total: data.pages.at(-1)?.total ?? 0,
    }),
  })

/** Відгуки про організацію з «Показати ще»: довантажувати є що, поки показано менше за total */
export const useOrganizationFeedbacks = (organizationId: number) =>
  useInfiniteQuery({
    queryKey: ['organizations', 'feedbacks', organizationId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchOrganizationFeedbacks(organizationId, pageParam),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + ORGANIZATION_FEEDBACKS_PAGE_SIZE < lastPage.total
        ? lastOffset + ORGANIZATION_FEEDBACKS_PAGE_SIZE
        : undefined,
    enabled: Number.isInteger(organizationId) && organizationId > 0,
    select: (data) => ({
      items: data.pages.flatMap((page) => page.items),
      total: data.pages.at(-1)?.total ?? 0,
      averageRating: data.pages[0]?.average_rating ?? null,
      distribution: data.pages[0]?.rating_distribution ?? {},
    }),
  })

export const MY_ORGANIZATIONS_QUERY_KEY = ['organizations', 'mine'] as const

/** Членства поточного користувача; лише для того, хто увійшов */
export const useMyOrganizations = (enabled: boolean) =>
  useQuery({
    queryKey: MY_ORGANIZATIONS_QUERY_KEY,
    queryFn: fetchMyOrganizations,
    enabled,
    meta: USER_SCOPED_META,
  })

const myJoinRequestKey = (organizationId: number) =>
  ['organizations', 'join-request', organizationId] as const

/** Остання заявка користувача до організації (або `null`) */
export const useMyJoinRequest = (organizationId: number, enabled: boolean) =>
  useQuery({
    queryKey: myJoinRequestKey(organizationId),
    queryFn: () => fetchMyJoinRequest(organizationId),
    enabled,
    meta: USER_SCOPED_META,
  })

/** Подати заявку: після успіху кнопка одразу переходить у «Запит очікує» */
export const useCreateJoinRequest = (organizationId: number) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (message: string) => createJoinRequest(organizationId, message),
    onSuccess: (joinRequest) => {
      queryClient.setQueryData(myJoinRequestKey(organizationId), joinRequest)
    },
  })
}

const incomingRequestsKey = (organizationId: number | undefined) =>
  ['organizations', 'incoming-requests', organizationId] as const

/** Заявки на вступ, що чекають розгляду (кабінет організації) */
export const useIncomingJoinRequests = (
  organizationId: number | undefined,
  enabled: boolean,
) =>
  useQuery({
    queryKey: incomingRequestsKey(organizationId),
    queryFn: () => fetchIncomingJoinRequests(organizationId as number),
    // Заявки бачать лише власник і адміністратори: після виходу прибираємо з кешу
    meta: USER_SCOPED_META,
    enabled: enabled && Boolean(organizationId),
    // Учаснику без прав бекенд відповідає 403 — повторювати немає сенсу
    retry: false,
  })

/**
 * Схвалити або відхилити заявку на вступ. Після успіху заявка зникає зі списку
 * (показуємо лише pending), а дані організації оновлюються — у ній новий учасник.
 */
export const useReviewJoinRequest = (organizationId: number | undefined) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: JoinRequestDecision }) =>
      reviewJoinRequest(id, status),
    onSuccess: (_data, { id }) => {
      queryClient.setQueryData<OrganizationJoinRequest[]>(
        incomingRequestsKey(organizationId),
        (old) => old?.filter((r) => r.id !== id),
      )
    },
    // І після помилки (заявку вже розглянув інший адмін) — свіжий список із бекенду
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ['organizations'] }),
  })
}

const ignoredUsersKey = (organizationId: number | undefined) =>
  ['organizations', 'ignored-users', organizationId] as const

/** Ігноровані волонтери організації (бачать власник і адміністратори) */
export const useIgnoredUsers = (
  organizationId: number | undefined,
  enabled: boolean,
) =>
  useQuery({
    queryKey: ignoredUsersKey(organizationId),
    queryFn: () => fetchIgnoredUsers(organizationId as number),
    enabled: enabled && Boolean(organizationId),
    meta: USER_SCOPED_META,
    retry: false,
  })

/** Зняти ігнор; після успіху волонтер зникає зі списку */
export const useUnignoreUser = (organizationId: number | undefined) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (userId: number) =>
      unignoreUser(organizationId as number, userId),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: ignoredUsersKey(organizationId),
      }),
  })
}

/** Ролі організації: одним запитом на сторінку, а не на кожну картку учасника */
export const useOrganizationRoles = (organizationId: number | undefined) =>
  useQuery({
    queryKey: ['organizations', 'roles', organizationId],
    queryFn: () => fetchOrganizationRoles(organizationId!),
    enabled: Boolean(organizationId),
    meta: USER_SCOPED_META,
  })

/**
 * Зміни ролей і складу: скидаємо все під ['organizations'] (ролі, учасники, членства) і
 * /auth/me — права поточного користувача теж могли змінитися
 */
const useOrganizationMutation = <TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
) => {
  const invalidate = useInvalidateOrganizationData()
  return useMutation({ mutationFn, onSettled: invalidate })
}

export const useCreateOrganizationRole = (organizationId: number) =>
  useOrganizationMutation((role: OrganizationRoleInput) =>
    createOrganizationRole(organizationId, role),
  )

export const useUpdateOrganizationRole = (organizationId: number) =>
  useOrganizationMutation(
    ({
      roleId,
      ...role
    }: Partial<OrganizationRoleInput> & { roleId: number }) =>
      updateOrganizationRole(organizationId, roleId, role),
  )

export const useDeleteOrganizationRole = (organizationId: number) =>
  useOrganizationMutation((roleId: number) =>
    deleteOrganizationRole(organizationId, roleId),
  )

export const useAssignMemberRole = (organizationId: number) =>
  useOrganizationMutation(
    ({ userId, roleId }: { userId: number; roleId: number }) =>
      assignMemberRole(organizationId, userId, roleId),
  )

export const useRemoveOrganizationMember = (organizationId: number) =>
  useOrganizationMutation((userId: number) =>
    removeOrganizationMember(organizationId, userId),
  )

/**
 * Вийти з організації. `onLeft` (перехід з кабінету) виконується до оновлення даних: інакше
 * OrgRoute першим побачить, що організації немає, і сторінка зникне разом з обробником.
 * Дані покинутої організації лише позначаємо застарілими, без повторних запитів: вони б
 * отримали 404. Членства й /auth/me оновлюємо одразу — з них береться активна організація
 */
export const useLeaveOrganization = (onLeft: () => void) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: leaveOrganization,
    onSuccess: async () => {
      onLeft()
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations'],
          refetchType: 'none',
        }),
        queryClient.invalidateQueries({ queryKey: MY_ORGANIZATIONS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY }),
      ])
    },
  })
}

/**
 * Видалення відхиленої організації (issue #130). Як і після виходу з організації, спершу
 * йдемо з її сторінок (onDeleted), а потім оновлюємо дані: запити видаленої організації
 * не перезапитуються, бо бекенд відповів би на них 404
 */
export const useDeleteOrganization = (onDeleted: () => void) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteOrganization,
    onSuccess: async () => {
      onDeleted()
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations'],
          refetchType: 'none',
        }),
        queryClient.invalidateQueries({ queryKey: MY_ORGANIZATIONS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY }),
      ])
    },
  })
}
/**
 * Проєкти кабінету з фільтром статусу й пошуком за назвою (на бекенді); «Показати ще»
 * довантажує наступні 20. Ключ під ['organizations', ...]: зміни проєктів і членства
 * скидають його разом з іншими даними організацій.
 */
export const useMyOrganizationProjects = (
  organizationId: number | undefined,
  status: ProjectStatus | null,
  search: string,
) =>
  useInfiniteQuery({
    queryKey: [
      'organizations',
      'me',
      'projects',
      organizationId,
      status,
      search,
    ],
    queryFn: ({ pageParam }) =>
      fetchMyOrganizationProjects(organizationId!, status, search, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + ORGANIZATION_PROJECTS_PAGE_SIZE < lastPage.total
        ? lastOffset + ORGANIZATION_PROJECTS_PAGE_SIZE
        : undefined,
    enabled: Boolean(organizationId),
    meta: USER_SCOPED_META,
    // Проєкт, створений між сторінками, зсуває offset, і останній проєкт попередньої
    // сторінки приходить ще раз
    select: (data) => ({
      items: uniqueBy(
        data.pages.flatMap((page) => page.items),
        (project) => project.id,
      ),
      total: data.pages.at(-1)?.total ?? 0,
    }),
  })
