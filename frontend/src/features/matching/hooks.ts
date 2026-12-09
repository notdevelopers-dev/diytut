import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { reviewJoinRequest } from '@/features/organizations/api'
import { USER_SCOPED_META } from '@/lib/query-client'
import { uniqueBy } from '@/lib/unique'
import type { JoinRequestDecision } from '@/types/organization'
import {
  acceptInvitation,
  applyToProject,
  createInvitation,
  declineInvitation,
  DECK_PAGE_SIZE,
  fetchApplicantDeck,
  fetchMyInvitations,
  fetchProjectFeed,
  fetchSentInvitations,
  fetchVolunteerDeck,
  INVITATIONS_PAGE_SIZE,
  resetProjectSkips,
  resetVolunteerSkips,
  skipProject,
  skipVolunteer,
} from './api'
import type { Page } from '@/types/common'

export type SwipeDirection = 'left' | 'right'

/** Мутації свайпів: колода довантажує картки, лише коли жодна з них не триває */
export const SWIPE_MUTATION_KEY = ['matching', 'swipe'] as const

const FEED_KEY = ['matching', 'feed'] as const
const MY_INVITATIONS_KEY = ['matching', 'invitations', 'mine'] as const
const applicantsKey = (organizationId: number | undefined) =>
  ['matching', 'applicants', organizationId] as const
const volunteersKey = (projectId: number) =>
  ['matching', 'volunteers', projectId] as const
const sentInvitationsKey = (projectId: number) =>
  ['matching', 'sent-invitations', projectId] as const

/**
 * Колоди не кешуємо між відкриттями (gcTime 0): на сторінці вже розібрані картки ховає
 * стан колоди, а після повернення закешована відповідь показала б їх знову.
 */
const DECK_QUERY_OPTIONS = { gcTime: 0, meta: USER_SCOPED_META } as const

/** Сторінки списку зі зсувом offset: наступна, поки не завантажено всі total */
const nextOffset = <T>(
  lastPage: Page<T>,
  _pages: Page<T>[],
  lastOffset: number,
) =>
  lastOffset + INVITATIONS_PAGE_SIZE < lastPage.total
    ? lastOffset + INVITATIONS_PAGE_SIZE
    : undefined

const flattenPages = <T extends { id: number }>(data: {
  pages: Page<T>[]
}) => ({
  // Новий елемент між сторінками зсуває offset, і останній попередньої приходить ще раз
  items: uniqueBy(
    data.pages.flatMap((page) => page.items),
    (item) => item.id,
  ),
  total: data.pages.at(-1)?.total ?? 0,
})

/** Заявка волонтера змінює кнопки «Приєднатись» і список «Мої заявки» */
const invalidateMyRequests = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({
      queryKey: ['projects', 'my-request-statuses'],
    }),
    queryClient.invalidateQueries({ queryKey: ['projects', 'my-requests'] }),
  ])

// ——— Волонтер ———

/** Стрічка проєктів для свайпів */
export const useProjectFeed = () =>
  useQuery({
    queryKey: FEED_KEY,
    queryFn: fetchProjectFeed,
    ...DECK_QUERY_OPTIONS,
  })

/** Свайп у стрічці: праворуч — заявка на проєкт, ліворуч — пропустити */
export const useSwipeProject = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: SWIPE_MUTATION_KEY,
    mutationFn: ({
      projectId,
      direction,
    }: {
      projectId: number
      direction: SwipeDirection
    }) =>
      direction === 'right'
        ? applyToProject(projectId).then(() => undefined)
        : skipProject(projectId),
    onSuccess: (_result, { direction }) => {
      if (direction === 'right') void invalidateMyRequests(queryClient)
    },
  })
}

/**
 * Повернути пропущені проєкти й почати стрічку спочатку. onReset очищає стан колоди
 * до нового запиту, щоб повернуті картки не сховав старий список розібраних.
 */
export const useResetProjectSkips = (onReset: () => void) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: resetProjectSkips,
    onSuccess: () => {
      onReset()
      return queryClient.resetQueries({ queryKey: FEED_KEY })
    },
  })
}

/** Запрошення волонтеру з «Показати ще» */
export const useMyInvitations = () =>
  useInfiniteQuery({
    queryKey: MY_INVITATIONS_KEY,
    queryFn: ({ pageParam }) => fetchMyInvitations(pageParam),
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    meta: USER_SCOPED_META,
    select: flattenPages,
  })

/** Прийняти або відхилити запрошення */
export const useRespondToInvitation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, accept }: { id: number; accept: boolean }) =>
      accept ? acceptInvitation(id) : declineInvitation(id),
    onSuccess: (_result, { accept }) => {
      // Прийняте запрошення — це схвалена заявка: оновлюємо й заявки, й сторінку проєкту
      if (accept) {
        void invalidateMyRequests(queryClient)
        void queryClient.invalidateQueries({
          queryKey: ['projects', 'detail'],
        })
      }
    },
    // І після відмови бекенду (місць уже немає, проєкт скасовано) стан запрошень змінився
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: MY_INVITATIONS_KEY }),
  })
}

// ——— Організація ———

/**
 * Колода заявок організації. Наступна порція — за курсором після останньої завантаженої
 * заявки: відкладені «на потім» і вже розглянуті вона не повертає.
 */
export const useApplicantDeck = (
  organizationId: number | undefined,
  projectId: number | null,
  enabled: boolean,
) =>
  useInfiniteQuery({
    queryKey: [...applicantsKey(organizationId), projectId],
    queryFn: ({ pageParam }) =>
      fetchApplicantDeck(organizationId!, projectId, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (lastPage) =>
      lastPage.items.length === DECK_PAGE_SIZE
        ? (lastPage.items.at(-1)?.join_request.id ?? null)
        : null,
    enabled: enabled && Boolean(organizationId),
    // Учаснику без прав бекенд відповідає 403 — повторювати немає сенсу
    retry: false,
    ...DECK_QUERY_OPTIONS,
  })

/** Почати колоду заявок спочатку: з відкладеними, але без уже розглянутих */
export const useRestartApplicantDeck = (organizationId: number | undefined) => {
  const queryClient = useQueryClient()
  return () =>
    queryClient.resetQueries({ queryKey: applicantsKey(organizationId) })
}

/** Свайп заявки: праворуч — прийняти, ліворуч — відхилити */
export const useDecideApplicant = (organizationId: number | undefined) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: SWIPE_MUTATION_KEY,
    mutationFn: ({
      joinRequestId,
      status,
    }: {
      joinRequestId: number
      status: JoinRequestDecision
    }) => reviewJoinRequest(joinRequestId, status),
    // Рішення змінює заявки кабінету, склад організації й зайняті місця проєкту
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['organizations', 'incoming-requests', organizationId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['projects', 'join-requests'],
        }),
        queryClient.invalidateQueries({ queryKey: ['projects', 'detail'] }),
      ]),
  })
}

/** Волонтери, відкриті до запрошень, для проєкту */
export const useVolunteerDeck = (projectId: number | null) =>
  useQuery({
    queryKey: volunteersKey(projectId ?? 0),
    queryFn: () => fetchVolunteerDeck(projectId!),
    enabled: Boolean(projectId),
    retry: false,
    ...DECK_QUERY_OPTIONS,
  })

/** Свайп волонтера: праворуч — запросити на проєкт, ліворуч — пропустити */
export const useSwipeVolunteer = (projectId: number) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: SWIPE_MUTATION_KEY,
    mutationFn: ({
      userId,
      direction,
      message,
    }: {
      userId: number
      direction: SwipeDirection
      message: string
    }) =>
      direction === 'right'
        ? createInvitation(projectId, userId, message).then(() => undefined)
        : skipVolunteer(projectId, userId),
    onSuccess: (_result, { direction }) => {
      if (direction === 'right') {
        void queryClient.invalidateQueries({
          queryKey: sentInvitationsKey(projectId),
        })
      }
    },
  })
}

/** Повернути пропущених волонтерів проєкту й почати колоду спочатку (onReset — як вище) */
export const useResetVolunteerSkips = (
  projectId: number,
  onReset: () => void,
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => resetVolunteerSkips(projectId),
    onSuccess: () => {
      onReset()
      return queryClient.resetQueries({ queryKey: volunteersKey(projectId) })
    },
  })
}

/** Надіслані на проєкт запрошення з «Показати ще» */
export const useSentInvitations = (projectId: number | null) =>
  useInfiniteQuery({
    queryKey: sentInvitationsKey(projectId ?? 0),
    queryFn: ({ pageParam }) => fetchSentInvitations(projectId!, pageParam),
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    enabled: Boolean(projectId),
    retry: false,
    meta: USER_SCOPED_META,
    select: flattenPages,
  })
