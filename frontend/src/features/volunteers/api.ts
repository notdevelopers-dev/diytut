import { apiClient } from '@/lib/api-client'
import type { JoinRequest } from '@/types/organization'
import type { VolunteerCard, VolunteerFeedbackPage } from './types'

/** Скільки відгуків про волонтера показувати за раз */
export const VOLUNTEER_FEEDBACKS_PAGE_SIZE = 5

/**
 * Картка волонтера: бачить сам волонтер і організації з правом розглядати заявки чи
 * залишати відгуки, до яких він подавав заявку або в яких він учасник; решті — 403
 */
export const fetchVolunteerCard = async (
  userId: number,
): Promise<VolunteerCard> => {
  const { data } = await apiClient.get<VolunteerCard>(`/users/${userId}/card`)
  return data
}

/** Відгуки організацій про волонтера, нові першими (доступ — як до картки) */
export const fetchVolunteerFeedbacks = async (
  userId: number,
  offset: number,
): Promise<VolunteerFeedbackPage> => {
  const { data } = await apiClient.get<VolunteerFeedbackPage>(
    `/users/${userId}/feedbacks`,
    { params: { limit: VOLUNTEER_FEEDBACKS_PAGE_SIZE, offset } },
  )
  return data
}

/**
 * Заявка, з якої відкрито картку (`?request=…`): GET /join-requests/{id}. Бачать її лише
 * учасники з правом розглядати заявки організації заявки (іншим — 403, чужа — 404).
 */
export const fetchJoinRequest = async (
  joinRequestId: number,
): Promise<JoinRequest> => {
  const { data } = await apiClient.get<JoinRequest>(
    `/join-requests/${joinRequestId}`,
  )
  return data
}
