import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { USER_SCOPED_META } from '@/lib/query-client'
import {
  fetchVolunteerCard,
  fetchVolunteerFeedbacks,
  findPendingJoinRequest,
  VOLUNTEER_FEEDBACKS_PAGE_SIZE,
} from './api'
import type { PendingRequestLookup } from './types'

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
 * Заявка на розгляді, з якої відкрито картку: кнопки рішення показуємо, лише якщо вона
 * ще чекає на розгляд. Інакше після F5 чи за старим посиланням бекенд відповів би
 * join_request_already_reviewed.
 */
export const usePendingJoinRequest = (
  lookup: PendingRequestLookup,
  enabled: boolean,
) =>
  useQuery({
    queryKey: [
      'volunteers',
      'pending-request',
      lookup.requestId,
      lookup.projectId,
      lookup.organizationId,
    ],
    queryFn: () => findPendingJoinRequest(lookup),
    enabled: enabled && lookup.requestId > 0,
    // Черга заявок залежить від того, хто увійшов: після виходу прибираємо з кешу
    meta: USER_SCOPED_META,
  })
