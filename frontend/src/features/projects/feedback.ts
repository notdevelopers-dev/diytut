import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client'
import { hasApiError } from '@/lib/errors'
import { USER_SCOPED_META } from '@/lib/query-client'

/** Відгук волонтера про проєкт (ProjectFeedbackItem) */
export interface ProjectFeedback {
  id: number
  attendance_id: number
  /** 1–5 */
  rating: number
  comment: string | null
  created_at: string
  /** Лише ім'я з ініціалом прізвища; `null`, якщо автор видалив акаунт */
  author: { name: string } | null
}

/** GET /api/projects/{id}/feedbacks (ProjectFeedbackPage) */
export interface ProjectFeedbackPage {
  average_rating: number | null
  total: number
  items: ProjectFeedback[]
}

/** Скільки відгуків про проєкт показувати за раз */
export const PROJECT_FEEDBACKS_PAGE_SIZE = 5

/** Найдовший коментар, який приймає бекенд */
export const FEEDBACK_COMMENT_MAX = 2000

/** Відгуки волонтерів про проєкт, нові першими; видимість — як у самого проєкту */
export const fetchProjectFeedbacks = async (
  projectId: number,
  offset: number,
): Promise<ProjectFeedbackPage> => {
  const { data } = await apiClient.get<ProjectFeedbackPage>(
    `/projects/${projectId}/feedbacks`,
    { params: { limit: PROJECT_FEEDBACKS_PAGE_SIZE, offset } },
  )
  return data
}

/**
 * Відгук волонтера про проєкт за записом участі (R-28): лише після нарахування годин
 * понад 0 і лише один на участь (повторний — 409)
 */
export const createProjectFeedback = async ({
  attendanceId,
  rating,
  comment,
}: {
  attendanceId: number
  rating: number
  comment: string
}) => {
  const { data } = await apiClient.post(
    `/attendances/${attendanceId}/feedback`,
    { target: 'project', rating, comment: comment.trim() || null },
  )
  return data as { id: number }
}

/** Відгуки про проєкт з «Показати ще» */
export const useProjectFeedbacks = (projectId: number) =>
  useInfiniteQuery({
    queryKey: ['projects', 'feedbacks', projectId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchProjectFeedbacks(projectId, pageParam),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + PROJECT_FEEDBACKS_PAGE_SIZE < lastPage.total
        ? lastOffset + PROJECT_FEEDBACKS_PAGE_SIZE
        : undefined,
    enabled: projectId > 0,
    select: (data) => ({
      items: data.pages.flatMap((page) => page.items),
      total: data.pages.at(-1)?.total ?? 0,
      averageRating: data.pages[0]?.average_rating ?? null,
    }),
  })

const LEFT_FEEDBACKS_KEY = ['users', 'me', 'feedbacks-left'] as const

/**
 * Записи участі, про які волонтер уже залишив відгук у цій сесії. Бекенд не повідомляє,
 * чи відгук уже є, тож дізнаємося про це з відповіді (201) або відмови (409).
 */
export const useLeftFeedbacks = () =>
  useQuery({
    queryKey: LEFT_FEEDBACKS_KEY,
    queryFn: () => [] as number[],
    staleTime: Infinity,
    meta: USER_SCOPED_META,
  })

/** Залишити відгук про проєкт; і успіх, і 409 позначають участь як «відгук залишено» */
export const useCreateProjectFeedback = () => {
  const queryClient = useQueryClient()
  const markLeft = (attendanceId: number) =>
    queryClient.setQueryData<number[]>(LEFT_FEEDBACKS_KEY, (ids = []) =>
      ids.includes(attendanceId) ? ids : [...ids, attendanceId],
    )
  return useMutation({
    mutationFn: createProjectFeedback,
    onSuccess: (_data, { attendanceId }) => {
      markLeft(attendanceId)
      // Нова оцінка змінює відгуки й рейтинг проєкту та організації
      void queryClient.invalidateQueries({
        queryKey: ['projects', 'feedbacks'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['organizations', 'feedbacks'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['organizations', 'detail'],
      })
    },
    onError: (error, { attendanceId }) => {
      if (hasApiError(error, 'feedback_already_exists')) markLeft(attendanceId)
      // Години тим часом виправили на 0: перечитуємо історію, і кнопка зникне
      if (hasApiError(error, 'feedback_requires_hours')) {
        void queryClient.invalidateQueries({
          queryKey: ['users', 'me', 'hours'],
        })
      }
    },
  })
}
