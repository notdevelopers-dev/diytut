import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/hooks'
import { reviewJoinRequest } from '@/features/organizations/api'
import { USER_SCOPED_META } from '@/lib/query-client'
import { uniqueBy } from '@/lib/unique'
import type {
  JoinRequest,
  JoinRequestDecision,
  JoinRequestStatus,
} from '@/types/organization'
import type {
  ExperienceLevel,
  ProjectCategory,
  ProjectJoinRequestStatus,
} from '@/types/project'
import {
  ATTENDANCES_PAGE_SIZE,
  cancelProject,
  cancelProjectJoinRequest,
  confirmAttendances,
  createProjectJoinRequest,
  createVolunteerFeedback,
  fetchCategories,
  fetchMyProjectRequests,
  fetchMyProjectRequestStatuses,
  fetchProject,
  fetchProjectAttendances,
  fetchProjectJoinRequests,
  fetchProjects,
  fetchTagSuggestions,
  updateAttendance,
} from './api'
import type { AttendanceEntry } from './api'

/** 12 ділиться і на 2, і на 3, і на 4 колонки: ряди сітки лишаються повними */
export const PROJECTS_PAGE_SIZE = 12

/** Ліміти бекенду для ?tags= (app.routers.projects) */
const MAX_TAG_FILTERS = 20
const MAX_TAG_FILTER_LENGTH = 100

/**
 * Рядок пошуку → текст і хештеги: «прибирання #толока #Дніпро» дає
 * search «прибирання» і tags [«толока», «дніпро»]. Самотній «#» ігнорується;
 * регістр і апострофи бекенд нормалізує сам.
 */
export const parseSearchQuery = (
  query: string,
): { search: string; tags: string[] } => {
  const words = query.trim().split(/\s+/).filter(Boolean)
  const tags = words
    .filter((word) => word.startsWith('#'))
    .map((word) => word.replace(/^#+/, ''))
    .filter((tag) => tag.length > 0 && tag.length <= MAX_TAG_FILTER_LENGTH)
  const search = words.filter((word) => !word.startsWith('#')).join(' ')
  return { search, tags: [...new Set(tags)].slice(0, MAX_TAG_FILTERS) }
}

export interface ProjectFilters {
  /** Рядок із поля пошуку: текст і/або #хештеги */
  query: string
  cityId: number | null
  categories: ProjectCategory[]
  /** Проміжок часу події (ISO 8601); null — без межі */
  dateFrom?: string | null
  dateTo?: string | null
  /** true — лише 18+, false — лише відкриті для неповнолітніх; null — усі */
  isAdultOnly?: boolean | null
  /** Рівень волонтера: проєкти, на які з ним можна подати заявку; null — усі */
  experienceLevel?: ExperienceLevel | null
}

/**
 * Каталог із кнопкою «Показати ще»: пошук, хештеги, сфери, місто, дати, вік, рівень і
 * зсув виконує бекенд. Довантажувати є що, поки показано менше, ніж total.
 */
export const useProjects = (
  {
    query,
    cityId,
    categories,
    dateFrom = null,
    dateTo = null,
    isAdultOnly = null,
    experienceLevel = null,
  }: ProjectFilters,
  pageSize = PROJECTS_PAGE_SIZE,
) => {
  const { search, tags } = parseSearchQuery(query)
  // Порядок вибраних сфер не важливий: однаковий ключ кешу для однакового набору
  const sortedCategories = [...categories].sort()
  return useInfiniteQuery({
    queryKey: [
      'projects',
      'list',
      {
        search,
        tags,
        cityId,
        categories: sortedCategories,
        dateFrom,
        dateTo,
        isAdultOnly,
        experienceLevel,
        pageSize,
      },
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      fetchProjects({
        search,
        tags,
        city_id: cityId,
        categories: sortedCategories,
        date_from: dateFrom,
        date_to: dateTo,
        is_adult_only: isAdultOnly,
        experience_level: experienceLevel,
        limit: pageSize,
        offset: pageParam,
      }),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + pageSize < lastPage.total
        ? lastOffset + pageSize
        : undefined,
    // Поки йде новий пошук, лишаємо попередні результати замість скелетонів
    placeholderData: keepPreviousData,
    // Учасникам бекенд віддає точні час і адресу (R-22)
    meta: USER_SCOPED_META,
    select: (data) => ({
      items: data.pages.flatMap((page) => page.items),
      total: data.pages.at(-1)?.total ?? 0,
    }),
  })
}

/** Сфери для фільтра й підписів на картках */
export const useCategories = () =>
  useQuery({
    queryKey: ['projects', 'categories'],
    queryFn: fetchCategories,
    // Список змінюється лише з деплоєм
    staleTime: Infinity,
  })

/**
 * Підказки хештегів для форми проєкту. prefix уже без «#» і відкладений (useDebounce),
 * тож запит іде після паузи в наборі, а не на кожну літеру; повторні префікси беруться
 * з кешу. Хештеги каталогу змінюються повільно, тож хвилина свіжості достатня.
 */
export const useTagSuggestions = (prefix: string, enabled: boolean) =>
  useQuery({
    queryKey: ['projects', 'tag-suggestions', prefix],
    queryFn: () => fetchTagSuggestions(prefix),
    enabled,
    staleTime: 60 * 1000,
    // Поки йде запит для нового префікса, лишаємо попередні підказки, щоб список не блимав
    placeholderData: keepPreviousData,
  })

const MY_REQUEST_STATUSES_KEY = ['projects', 'my-request-statuses'] as const

/**
 * Стани кнопок «Приєднатись» для карток сторінки: запит на кожні PROJECTS_PAGE_SIZE
 * карток, а не на кожну. Каталог дописує проєкти сторінками, тож «Показати ще» додає
 * один запит, а вже завантажені групи лишаються в кеші.
 */
export const useMyProjectRequestStatuses = (projectIds: number[]) => {
  const {
    isAuthenticated,
    isProfileComplete,
    isLoading: isAuthLoading,
  } = useAuth()
  // Заявки має лише користувач із заповненою анкетою
  const canHaveRequests = isAuthenticated && isProfileComplete
  const chunks: number[][] = []
  for (let i = 0; i < projectIds.length; i += PROJECTS_PAGE_SIZE) {
    chunks.push(projectIds.slice(i, i + PROJECTS_PAGE_SIZE))
  }
  return useQueries({
    queries: chunks.map((ids) => ({
      queryKey: [...MY_REQUEST_STATUSES_KEY, ids],
      queryFn: () => fetchMyProjectRequestStatuses(ids),
      enabled: canHaveRequests,
      meta: USER_SCOPED_META,
    })),
    combine: (results) => ({
      canHaveRequests,
      isLoading:
        isAuthLoading ||
        (canHaveRequests && results.some((result) => result.isLoading)),
      // Без входу — порожньо: кеш попереднього користувача не показуємо
      statuses: new Map<number, ProjectJoinRequestStatus>(
        canHaveRequests
          ? results.flatMap((result) =>
              (result.data ?? []).map((status) => [status.project_id!, status]),
            )
          : [],
      ),
    }),
  })
}

/** Підставляє нову заявку в групу станів, де є її проєкт, без повторного запиту */
const putStatus = (queryClient: QueryClient, joinRequest: JoinRequest) => {
  const status: ProjectJoinRequestStatus = {
    ...joinRequest,
    can_reapply_at: null,
    // Щойно подану ще можна скасувати; точний дедлайн прийде з наступним запитом статусу
    can_cancel: joinRequest.status === 'pending',
    cancel_deadline: null,
  }
  for (const [key, data] of queryClient.getQueriesData<
    ProjectJoinRequestStatus[]
  >({ queryKey: MY_REQUEST_STATUSES_KEY })) {
    const ids = key[2] as number[]
    if (!ids.includes(status.project_id!)) continue
    queryClient.setQueryData(key, [
      ...(data ?? []).filter((item) => item.project_id !== status.project_id),
      status,
    ])
  }
}

const useJoinRequestMutation = <TVariables>(
  mutationFn: (variables: TVariables) => Promise<JoinRequest>,
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: (joinRequest) => {
      putStatus(queryClient, joinRequest)
      // Нова чи скасована заявка змінює й список «Мої заявки»
      void queryClient.invalidateQueries({ queryKey: MY_REQUESTS_KEY })
    },
    // Стан кнопки міг застаріти (заявку змінено з іншої вкладки тощо): перечитуємо
    onError: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: MY_REQUEST_STATUSES_KEY }),
        queryClient.invalidateQueries({ queryKey: MY_REQUESTS_KEY }),
      ]),
  })
}

const MY_REQUESTS_KEY = ['projects', 'my-requests'] as const

/** «Мої заявки»: сторінка власних заявок на проєкти зі зсувом offset */
export const useMyProjectRequests = (offset: number) =>
  useQuery({
    queryKey: [...MY_REQUESTS_KEY, offset],
    queryFn: () => fetchMyProjectRequests(offset),
    // Під час переходу між сторінками лишаємо попередню замість скелетона
    placeholderData: keepPreviousData,
    meta: USER_SCOPED_META,
  })

/** Подати заявку: після успіху кнопка одразу переходить у «Запит очікує» */
export const useCreateProjectJoinRequest = (projectId: number) =>
  useJoinRequestMutation((message: string) =>
    createProjectJoinRequest(projectId, message),
  )

/** Скасувати заявку: кнопка знову стає «Приєднатись» */
export const useCancelProjectJoinRequest = (projectId: number) =>
  useJoinRequestMutation(() => cancelProjectJoinRequest(projectId))

const projectDetailKey = (projectId: number) =>
  ['projects', 'detail', projectId] as const
const projectRequestsKey = (projectId: number) =>
  ['projects', 'join-requests', projectId] as const

/** Проєкт із числом зайнятих місць (для «Місця x/y» на сторінці заявок) */
export const useProject = (projectId: number) =>
  useQuery({
    queryKey: projectDetailKey(projectId),
    queryFn: () => fetchProject(projectId),
    enabled: projectId > 0,
    // Чернетку бачать лише учасники організації: після виходу прибираємо з кешу
    meta: USER_SCOPED_META,
  })

/**
 * Заявки на проєкт зі статусом і пошуком (на бекенді); «Показати ще» довантажує
 * наступні 20. Лічильники статусів — з останньої сторінки.
 */
export const useProjectJoinRequests = (
  projectId: number,
  status: JoinRequestStatus,
  search: string,
  enabled: boolean,
) =>
  useInfiniteQuery({
    queryKey: [...projectRequestsKey(projectId), status, search],
    queryFn: ({ pageParam }) =>
      fetchProjectJoinRequests(projectId, status, pageParam, search),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0)
      return lastPage.items.length > 0 && loaded < lastPage.total
        ? loaded
        : undefined
    },
    // Поки шукаємо, лишаємо попередній список того самого проєкту й статусу
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === projectId &&
      previousQuery.queryKey[3] === status
        ? previous
        : undefined,
    enabled: enabled && projectId > 0,
    meta: USER_SCOPED_META,
    // Учаснику без прав бекенд відповідає 403 — повторювати немає сенсу
    retry: false,
  })

/**
 * Прийняти, відхилити або відхилити й ігнорувати заявку на проєкт. Після рішення
 * (і після відмови бекенду, напр. «місць немає») оновлюємо заявки, місця й ігнор, а
 * також «Вхідні запити» кабінету: там ця заявка теж є, і без оновлення лишилася б «на
 * розгляді» з активними кнопками.
 */
export const useReviewProjectJoinRequest = (projectId: number) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      status,
      ignore = false,
    }: {
      id: number
      status: JoinRequestDecision
      ignore?: boolean
    }) => reviewJoinRequest(id, status, ignore),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: projectRequestsKey(projectId),
        }),
        queryClient.invalidateQueries({
          queryKey: projectDetailKey(projectId),
        }),
        queryClient.invalidateQueries({
          queryKey: ['organizations', 'ignored-users'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['organizations', 'incoming-requests'],
        }),
      ]),
  })
}

const projectAttendancesKey = (projectId: number) =>
  ['projects', 'attendances', projectId] as const

/** Учасники проєкту зі станом участі; «Показати ще» довантажує наступні 100 */
export const useProjectAttendances = (projectId: number, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: projectAttendancesKey(projectId),
    queryFn: ({ pageParam }) => fetchProjectAttendances(projectId, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.length === ATTENDANCES_PAGE_SIZE
        ? pages.length * ATTENDANCES_PAGE_SIZE
        : undefined,
    enabled: enabled && projectId > 0,
    meta: USER_SCOPED_META,
    // Без права бекенд відповідає 403 — повторювати немає сенсу
    retry: false,
    // Учасник, що зник між сторінками (скасована заявка), зсуває offset, і хтось
    // приходить двічі: у пакеті це дало б 422 duplicate_users
    select: (data) =>
      uniqueBy(data.pages.flat(), (participant) => participant.user.id),
  })

/**
 * Після підтвердження чи виправлення (і після відмови: дані могли застаріти, напр. участь
 * уже підтвердив інший організатор) перечитуємо учасників і години проєкту
 */
const useAttendanceMutation = <TVariables, TResult>(
  projectId: number,
  mutationFn: (variables: TVariables) => Promise<TResult>,
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: projectAttendancesKey(projectId),
      }),
  })
}

export const useConfirmAttendances = (projectId: number) =>
  useAttendanceMutation(projectId, (entries: AttendanceEntry[]) =>
    confirmAttendances(projectId, entries),
  )

export const useUpdateAttendance = (projectId: number) =>
  useAttendanceMutation(
    projectId,
    ({ userId, hours }: { userId: number; hours: string }) =>
      updateAttendance(projectId, userId, hours),
  )

/**
 * Скасувати проєкт; оновлює проєкти, кабінет організації (дані під ['organizations']) і
 * лічильники на головній
 */
export const useCancelProject = (projectId: number) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (reason: string) => cancelProject(projectId, reason),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['organizations'] }),
        queryClient.invalidateQueries({ queryKey: ['home'] }),
      ]),
  })
}

/** Відгук про волонтера: після успіху рядок учасника показує «Відгук залишено» */
export const useCreateVolunteerFeedback = (projectId: number) =>
  useAttendanceMutation(projectId, createVolunteerFeedback)
