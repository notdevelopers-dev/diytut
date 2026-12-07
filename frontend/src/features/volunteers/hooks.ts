import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { USER_SCOPED_META } from '@/lib/query-client'
import {
  fetchVolunteerCard,
  fetchVolunteerFeedbacks,
  fetchJoinRequest,
  VOLUNTEER_FEEDBACKS_PAGE_SIZE,
} from './api'

const isValidId = (userId: number) => Number.isInteger(userId) && userId > 0

/** Картка волонтера; 403 і 404 не повторюємо (за замовчуванням 4xx і так не повторюються) */
export const useVolunteerCard = (userId: number) =>
  useQuery({
    queryKey: ['volunteers', 'card', userId],
    queryFn: () => fetchVolunteerCard(userId),
    enabled: isValidId(userId),
    // Доступ залежить від того, хто увійшов: після виходу прибираємо з кешу
    meta: USER_SCOPED_META,
  })

/** Відгуки організацій про волонтера з «Показати ще» */
export const useVolunteerFeedbacks = (userId: number, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: ['volunteers', 'feedbacks', userId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchVolunteerFeedbacks(userId, pageParam),
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastOffset + VOLUNTEER_FEEDBACKS_PAGE_SIZE < lastPage.total
        ? lastOffset + VOLUNTEER_FEEDBACKS_PAGE_SIZE
        : undefined,
    enabled: enabled && isValidId(userId),
    meta: USER_SCOPED_META,
    select: (data) => ({
      items: data.pages.flatMap((page) => page.items),
      total: data.pages.at(-1)?.total ?? 0,
      averageRating: data.pages[0]?.average_rating ?? null,
    }),
  })

/**
 * Заявка, з якої відкрито картку: кнопки рішення показуємо, лише поки вона чекає на
 * розгляд. Без кешу між відкриттями (staleTime і gcTime 0): інакше після рішення чи
 * «Назад» у браузері картка ще 30 с показувала б застарілий pending, а бекенд відповів
 * би join_request_already_reviewed.
 */
export const useJoinRequest = (joinRequestId: number, enabled: boolean) =>
  useQuery({
    queryKey: ['volunteers', 'join-request', joinRequestId],
    queryFn: () => fetchJoinRequest(joinRequestId),
    enabled: enabled && isValidId(joinRequestId),
    staleTime: 0,
    gcTime: 0,
    // Заявку бачать лише ті, хто її розглядає: після виходу прибираємо з кешу
    meta: USER_SCOPED_META,
  })
