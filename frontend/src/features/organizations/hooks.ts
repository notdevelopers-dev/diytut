import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { AUTH_ME_QUERY_KEY } from '@/features/auth/hooks'
import type { User } from '@/features/auth/types'
import { getErrorStatus } from '@/lib/errors'
import { USER_SCOPED_META } from '@/lib/query-client'
import type {
  IncomingJoinRequestsParams,
  OrganizationDraft,
  OrganizationDraftPayload,
  OrganizationRoleInput,
} from './api'
import { uniqueBy } from '@/lib/unique'
import type {
  JoinRequestDecision,
  OrganizationInvitation,
  OrganizationJoinRequestPage,
} from '@/types/organization'
import type { ProjectStatus } from '@/types/project'
import {
  answerInvitation,
  createOrganizationInvitation,
  fetchMyInvitation,
  fetchOrganizationInvitations,
  ORGANIZATION_INVITATIONS_PAGE_SIZE,
  revokeOrganizationInvitation,
  assignMemberRole,
  createJoinRequest,
  createOrganizationRole,
  deleteOrganization,
  deleteOrganizationRole,
  fetchOrganizationRoles,
  leaveOrganization,
  removeOrganizationMember,
  transferOrganizationOwnership,
  updateOrganizationRole,
  createOrganization,
  createOrganizationDraft,
  deleteOrganizationDraft,
  fetchIncomingJoinRequests,
  fetchOrganizationDraft,
  fetchOrganizationDrafts,
  submitOrganizationDraft,
  updateOrganizationDraft,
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

/**
 * Чернетки заявок на створення організації. Список і окрема чернетка — під різними ключами:
 * скидання списку не має перечитувати відкриту у формі чернетку
 */
const ORGANIZATION_DRAFTS_KEY = ['organizations', 'drafts'] as const
const organizationDraftListKey = [...ORGANIZATION_DRAFTS_KEY, 'list'] as const
const organizationDraftKey = (draftId: number) =>
  [...ORGANIZATION_DRAFTS_KEY, 'detail', draftId] as const

/** Чернетки користувача (профіль і форма створення) */
export const useOrganizationDrafts = (enabled = true) =>
  useQuery({
    queryKey: organizationDraftListKey,
    queryFn: fetchOrganizationDrafts,
    enabled,
    meta: USER_SCOPED_META,
  })

/** Одна чернетка для форми; `null` — форма без чернетки */
export const useOrganizationDraft = (draftId: number | null) =>
  useQuery({
    queryKey: organizationDraftKey(draftId ?? 0),
    queryFn: () => fetchOrganizationDraft(draftId as number),
    enabled: draftId !== null,
    meta: USER_SCOPED_META,
  })

/**
 * Зберегти чернетку: нову (POST) чи наявну (PATCH). Відповідь кладемо в кеш чернетки, тож
 * форма, що щойно створила чернетку й перейшла на її адресу, не чекає повторного запиту
 */
export const useSaveOrganizationDraft = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      draftId,
      payload,
    }: {
      draftId: number | null
      payload: OrganizationDraftPayload
    }) =>
      draftId === null
        ? createOrganizationDraft(payload)
        : updateOrganizationDraft(draftId, payload),
    onSuccess: (draft: OrganizationDraft) => {
      queryClient.setQueryData(organizationDraftKey(draft.id), draft)
      void queryClient.invalidateQueries({ queryKey: organizationDraftListKey })
    },
  })
}

/**
 * Чернетки вже немає (подали чи видалили, зокрема в іншій вкладці): прибираємо її з кешу,
 * щоб посилання на неї показало «Чернетку не знайдено», а не форму зі старими даними. Поки
 * форма ще показує цю чернетку, лише чекаємо: прибрати її з-під відкритої форми означало б
 * перечитати її й отримати 404. Тож запис зникає, щойно форма від нього відпишеться
 */
export const useForgetOrganizationDraft = () => {
  const queryClient = useQueryClient()
  return (draftId: number) => {
    void queryClient.invalidateQueries({ queryKey: organizationDraftListKey })
    const queryCache = queryClient.getQueryCache()
    const query = queryCache.find({
      queryKey: organizationDraftKey(draftId),
      exact: true,
    })
    if (!query) return
    if (query.getObserversCount() === 0) {
      queryCache.remove(query)
      return
    }
    const unsubscribe = queryCache.subscribe((event) => {
      if (
        event.query === query &&
        event.type === 'observerRemoved' &&
        query.getObserversCount() === 0
      ) {
        unsubscribe()
        queryCache.remove(query)
      }
    })
  }
}

/**
 * Після подачі чи видалення чернетки користувач іде з форми. Спершу оновлюємо членства й
 * /auth/me: інакше профіль на мить показав би режим волонтера чи іншу організацію, поки нова
 * не з'явиться в списку. Решту даних організацій лише позначаємо застарілими: відкрита у
 * формі чернетка не перечитується (вона дала б 404). Потім `onDone` (перехід) і лише після
 * нього чернетка зникає з кешу — щоб форма не встигла запросити її знову
 */
const useLeaveDraftMutation = <TResult>(
  mutationFn: (draftId: number) => Promise<TResult>,
  onDone: (result: TResult) => void,
) => {
  const queryClient = useQueryClient()
  const forgetDraft = useForgetOrganizationDraft()
  return useMutation({
    mutationFn,
    onSuccess: async (result, draftId) => {
      await queryClient.invalidateQueries({
        queryKey: ['organizations'],
        refetchType: 'none',
      })
      await Promise.all([
        queryClient.refetchQueries({ queryKey: MY_ORGANIZATIONS_QUERY_KEY }),
        queryClient.refetchQueries({ queryKey: AUTH_ME_QUERY_KEY }),
      ])
      onDone(result)
      forgetDraft(draftId)
    },
  })
}

/** Подати збережену чернетку на перевірку; `onSubmitted` отримує id нової організації */
export const useSubmitOrganizationDraft = (
  onSubmitted: (organization: { id: number }) => void,
) => useLeaveDraftMutation(submitOrganizationDraft, onSubmitted)

/** Видалити чернетку */
export const useDeleteOrganizationDraft = (onDeleted: () => void) =>
  useLeaveDraftMutation(deleteOrganizationDraft, onDeleted)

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

/**
 * Вигляд «Вхідних запитів» за замовчуванням. З ним же кабінет рахує заявки на розгляді
 * для бейджа на вкладці учасників: той самий ключ, тож при переході на вкладку запитів
 * повторного запиту немає.
 */
export const DEFAULT_INCOMING_REQUESTS_PARAMS: IncomingJoinRequestsParams = {
  status: 'all',
  target: 'all',
  search: '',
  sort: 'newest',
  offset: 0,
}

/** Заявки на вступ і на проєкти в кабінеті: сторінка, total і лічильники вкладок */
export const useIncomingJoinRequests = (
  organizationId: number | undefined,
  params: IncomingJoinRequestsParams,
  enabled: boolean,
) =>
  useQuery({
    queryKey: [...incomingRequestsKey(organizationId), params],
    queryFn: () => fetchIncomingJoinRequests(organizationId as number, params),
    // Заявки бачать лише власник і адміністратори: після виходу прибираємо з кешу
    meta: USER_SCOPED_META,
    enabled: enabled && Boolean(organizationId),
    // Під час перемикання вкладок, пошуку й сторінок таблиця не блимає порожнечею. Але
    // лише в межах однієї організації: заявки попередньої з активними кнопками рішення
    // не показуємо
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === organizationId ? previous : undefined,
    // Учаснику без прав бекенд відповідає 403 — повторювати немає сенсу
    retry: false,
  })

/**
 * Схвалити або відхилити заявку на вступ чи на проєкт. Після успіху заявка одразу
 * показує новий статус, а списки й лічильники заявок і дані організації (у ній новий
 * учасник) оновлюються з бекенду; для заявки на проєкт — і дані проєктів (зайняті місця,
 * заявки на сторінці проєкту).
 */
export const useReviewJoinRequest = (organizationId: number | undefined) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: number
      status: JoinRequestDecision
      /** Проєкт заявки на проєкт: після рішення оновлюються його дані */
      projectId?: number | null
    }) => reviewJoinRequest(id, status),
    onSuccess: (reviewed) => {
      // Поки списки оновлюються з бекенду: новий статус, рецензент — поточний користувач,
      // заявка переходить із «На розгляді» до «Опрацьованих» у лічильниках
      const me = queryClient.getQueryData<User | null>(AUTH_ME_QUERY_KEY)
      const reviewer = me?.id
        ? {
            id: Number(me.id),
            first_name: me.firstName ?? null,
            last_name: me.lastName ?? '',
          }
        : null
      // Лічильники залежать від виду заявок: змінюємо лише сторінки, де ця заявка
      // рахується, — «Усі запити» й той самий вид (target)
      queryClient.setQueriesData<OrganizationJoinRequestPage>(
        {
          queryKey: incomingRequestsKey(organizationId),
          predicate: (query) => {
            const params = query.queryKey[3] as
              IncomingJoinRequestsParams | undefined
            return (
              params?.target === 'all' || params?.target === reviewed.target
            )
          },
        },
        (old) =>
          old && {
            ...old,
            items: old.items.map((r) =>
              r.id === reviewed.id
                ? {
                    ...r,
                    status: reviewed.status,
                    reviewed_at: reviewed.reviewed_at,
                    reviewer,
                  }
                : r,
            ),
            counts: {
              pending: Math.max(0, old.counts.pending - 1),
              processed: old.counts.processed + 1,
            },
          },
      )
    },
    // І після помилки (заявку вже розглянув інший адмін) — свіжий список із бекенду
    onSettled: (_data, _error, { projectId }) => {
      void queryClient.invalidateQueries({ queryKey: ['organizations'] })
      if (projectId)
        void queryClient.invalidateQueries({ queryKey: ['projects'] })
    },
  })
}

const ignoredUsersKey = (organizationId: number | undefined) =>
  ['organizations', 'ignored-users', organizationId] as const

/**
 * Ігноровані волонтери організації (бачать ті, хто розглядає заявки) з пошуком на
 * бекенді; «Показати ще» довантажує наступні 20. `total` — скільки всього під пошуком.
 */
export const useIgnoredUsers = (
  organizationId: number | undefined,
  search: string,
  enabled: boolean,
) =>
  useInfiniteQuery({
    queryKey: [...ignoredUsersKey(organizationId), search],
    queryFn: ({ pageParam }) =>
      fetchIgnoredUsers(organizationId as number, {
        offset: pageParam,
        search,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0)
      return lastPage.items.length > 0 && loaded < lastPage.total
        ? loaded
        : undefined
    },
    // Поки шукаємо, лишаємо попередній список тієї самої організації
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === organizationId ? previous : undefined,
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

/** Передати власність: змінюються ролі двох учасників і права поточного користувача */
export const useTransferOwnership = (organizationId: number) =>
  useOrganizationMutation((userId: number) =>
    transferOrganizationOwnership(organizationId, userId),
  )

/**
 * Мутація, після якої користувач більше не в організації: вихід або видалення. `onExit`
 * (перехід з її сторінок) виконується до оновлення даних: інакше OrgRoute першим побачить,
 * що організації немає, і сторінка зникне разом з обробником. Дані організації лише
 * позначаємо застарілими, без повторних запитів: вони б отримали 404. Членства й /auth/me
 * оновлюємо одразу — з них береться активна організація
 */
const useExitOrganizationMutation = (
  mutationFn: (organizationId: number) => Promise<void>,
  onExit: () => void,
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      onExit()
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations'],
          refetchType: 'none',
        }),
        queryClient.invalidateQueries({ queryKey: MY_ORGANIZATIONS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY }),
      ])
    },
    // Відмова (403, 409) означає, що дані на сторінці застаріли: напр. організацію вже
    // подали на перевірку з іншої вкладки. Оновлюємо їх, щоб сторінка це показала
    onError: () =>
      queryClient.invalidateQueries({ queryKey: ['organizations'] }),
  })
}

/** Вийти з організації */
export const useLeaveOrganization = (onLeft: () => void) =>
  useExitOrganizationMutation(leaveOrganization, onLeft)

/** Видалити відхилену організацію назавжди (issue #130) */
export const useDeleteOrganization = (onDeleted: () => void) =>
  useExitOrganizationMutation(deleteOrganization, onDeleted)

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

const organizationInvitationsKey = (organizationId: number | undefined) =>
  ['organizations', 'invitations', organizationId] as const

/** Запрошення організації, на які ще не відповіли, з «Показати ще»; лише з manage_members */
export const useOrganizationInvitations = (
  organizationId: number | undefined,
  enabled: boolean,
) =>
  useInfiniteQuery({
    queryKey: organizationInvitationsKey(organizationId),
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchOrganizationInvitations(organizationId!, pageParam),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + ORGANIZATION_INVITATIONS_PAGE_SIZE < lastPage.total
        ? lastOffset + ORGANIZATION_INVITATIONS_PAGE_SIZE
        : undefined,
    enabled: Boolean(organizationId) && enabled,
    meta: USER_SCOPED_META,
    select: (data) => ({
      items: uniqueBy(
        data.pages.flatMap((page) => page.items),
        (invitation) => invitation.id,
      ),
      total: data.pages.at(-1)?.total ?? 0,
    }),
  })

/**
 * Запрошення й відкликання змінюють лише список запрошень, тож оновлюємо тільки його, а не
 * весь кеш організацій (склад з усіма сторінками, ролі, /auth/me): кожне запрошення інакше
 * витрачало б з десяток запитів з ліміту. Лише 403 означає, що права користувача застаріли:
 * тоді оновлюємо все, як і після змін складу
 */
const useInvitationMutation = <TVariables, TResult>(
  organizationId: number,
  mutationFn: (variables: TVariables) => Promise<TResult>,
) => {
  const queryClient = useQueryClient()
  const invalidateAll = useInvalidateOrganizationData()
  return useMutation({
    mutationFn,
    onSettled: (_data, error) =>
      error && getErrorStatus(error) === 403
        ? invalidateAll()
        : queryClient.invalidateQueries({
            queryKey: organizationInvitationsKey(organizationId),
          }),
  })
}

export const useCreateOrganizationInvitation = (organizationId: number) =>
  useInvitationMutation(
    organizationId,
    ({ login, roleId }: { login: string; roleId: number | null }) =>
      createOrganizationInvitation(organizationId, login, roleId),
  )

export const useRevokeOrganizationInvitation = (organizationId: number) =>
  useInvitationMutation(organizationId, (invitationId: number) =>
    revokeOrganizationInvitation(organizationId, invitationId),
  )

/** Чи запросила організація поточного користувача (запрошення без відповіді або null) */
export const useMyInvitation = (organizationId: number, enabled: boolean) =>
  useQuery({
    queryKey: ['organizations', 'my-invitation', organizationId],
    queryFn: () => fetchMyInvitation(organizationId),
    enabled,
    meta: USER_SCOPED_META,
  })

/**
 * Прийняти чи відхилити запрошення. Прийняття додає членство, тож оновлюємо дані
 * організацій і /auth/me (з них береться активна організація). onAnswered і onFailed — у
 * самій мутації, а не в mutate: банер запрошення зникає раніше, ніж спрацювали б колбеки
 * mutate: після прийняття користувач уже учасник, а після 409 запрошення вже немає (його
 * відкликали), тож і помилку в самому банері показати не вийде
 */
export const useAnswerInvitation = ({
  onAnswered,
  onFailed,
}: {
  onAnswered: (invitation: OrganizationInvitation) => void
  onFailed: (error: unknown) => void
}) => {
  const invalidate = useInvalidateOrganizationData()
  return useMutation({
    mutationFn: ({
      invitationId,
      status,
    }: {
      invitationId: number
      status: 'accepted' | 'declined'
    }) => answerInvitation(invitationId, status),
    onSuccess: onAnswered,
    onError: onFailed,
    onSettled: invalidate,
  })
}
