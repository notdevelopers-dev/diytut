import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { AUTH_ME_QUERY_KEY } from '@/features/auth/hooks'
import { USER_SCOPED_META } from '@/lib/query-client'
import {
  fetchMyCompletedProjects,
  fetchMyHours,
  fetchMyProjectAttendance,
  getMyProfile,
  MY_HOURS_PAGE_SIZE,
  MY_PROJECTS_PAGE_SIZE,
  setOpenToOffers,
  updateMyProfile,
} from './api'

/** Історія участі й участь в окремих проєктах: префікс, щоб оновити все разом */
export const MY_HOURS_QUERY_KEY = ['users', 'me', 'hours'] as const

/** Історія участі (години за проєкти) з «Показати ще» */
export const useMyHoursHistory = () =>
  useInfiniteQuery({
    queryKey: MY_HOURS_QUERY_KEY,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchMyHours(pageParam),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + MY_HOURS_PAGE_SIZE < lastPage.total
        ? lastOffset + MY_HOURS_PAGE_SIZE
        : undefined,
    meta: USER_SCOPED_META,
    select: (data) => ({
      items: data.pages.flatMap((page) => page.items),
      total: data.pages.at(-1)?.total ?? 0,
    }),
  })

/** Участь волонтера в проєкті: чи нараховано години й чи залишено відгук */
export const useMyProjectAttendance = (projectId: number, enabled: boolean) =>
  useQuery({
    queryKey: [...MY_HOURS_QUERY_KEY, 'project', projectId],
    queryFn: () => fetchMyProjectAttendance(projectId),
    enabled: enabled && projectId > 0,
    meta: USER_SCOPED_META,
  })

/** Завершені проєкти волонтера в профілі з «Показати ще» */
export const useMyCompletedProjects = () =>
  useInfiniteQuery({
    queryKey: ['users', 'me', 'projects', 'completed'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchMyCompletedProjects(pageParam),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastPage.hasMore ? lastOffset + MY_PROJECTS_PAGE_SIZE : undefined,
    meta: USER_SCOPED_META,
    select: (data) => data.pages.flatMap((page) => page.items),
  })

export const MY_PROFILE_QUERY_KEY = ['users', 'me'] as const

/** Повні дані анкети з GET /users/me (у /auth/me, наприклад, немає міста). */
export const useMyProfile = () =>
  useQuery({
    queryKey: MY_PROFILE_QUERY_KEY,
    queryFn: getMyProfile,
  })

/** Зберігає анкету й оновлює /auth/me: ім’я в шапці та меню беруться звідти. */
export const useUpdateMyProfile = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateMyProfile,
    onSuccess: async (profile) => {
      queryClient.setQueryData(MY_PROFILE_QUERY_KEY, profile)
      await queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY })
    },
  })
}

/** «Відкритий до запрошень»: у /auth/me цього поля немає, тож оновлюємо лише анкету */
export const useSetOpenToOffers = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: setOpenToOffers,
    onSuccess: (profile) => {
      queryClient.setQueryData(MY_PROFILE_QUERY_KEY, profile)
    },
  })
}
