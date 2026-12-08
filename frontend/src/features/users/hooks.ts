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
  fetchMyProjectAttendance,
  getMyProfile,
  MY_PROJECTS_PAGE_SIZE,
  updateMyProfile,
} from './api'

/**
 * Участь волонтера: історія в профілі й участь в окремих проєктах. Префікс, щоб після
 * відгуку про проєкт оновити все разом
 */
export const MY_HOURS_QUERY_KEY = ['users', 'me', 'hours'] as const

/** Участь волонтера в проєкті: чи нараховано години й чи залишено відгук */
export const useMyProjectAttendance = (projectId: number, enabled: boolean) =>
  useQuery({
    queryKey: [...MY_HOURS_QUERY_KEY, 'project', projectId],
    queryFn: () => fetchMyProjectAttendance(projectId),
    enabled: enabled && projectId > 0,
    meta: USER_SCOPED_META,
  })

/**
 * Історія участі в профілі: завершені проєкти з годинами й станом відгуку, з «Показати
 * ще». Ключ під MY_HOURS_QUERY_KEY: новий відгук одразу ховає кнопку «Залишити відгук»
 */
export const useMyCompletedProjects = () =>
  useInfiniteQuery({
    queryKey: [...MY_HOURS_QUERY_KEY, 'completed-projects'],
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
