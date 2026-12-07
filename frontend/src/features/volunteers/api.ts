import { apiClient } from '@/lib/api-client'
import type { JoinRequest } from '@/types/organization'
import type {
  PendingRequestLookup,
  VolunteerCard,
  VolunteerFeedbackPage,
} from './types'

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

/** Скільки заявок брати за запит, шукаючи ту, з якої відкрито картку (максимум бекенду) */
const REQUEST_LOOKUP_PAGE_SIZE = 100
/** Далі не шукаємо: черга на розгляд у тисячу заявок малоймовірна */
const REQUEST_LOOKUP_MAX_PAGES = 10

/**
 * Заявка на розгляді, з якої відкрито картку (`?request=…`, для проєкту ще `&project=…`).
 * Окремого GET /join-requests/{id} немає, тож шукаємо її в черзі на розгляд проєкту
 * або організації. `null` — заявку вже розглянуто чи скасовано, або її там немає.
 */
export const findPendingJoinRequest = async ({
  requestId,
  projectId,
  organizationId,
}: PendingRequestLookup): Promise<JoinRequest | null> => {
  for (let page = 0; page < REQUEST_LOOKUP_MAX_PAGES; page += 1) {
    const params = {
      limit: REQUEST_LOOKUP_PAGE_SIZE,
      offset: page * REQUEST_LOOKUP_PAGE_SIZE,
    }
    const { data } = projectId
      ? await apiClient.get<JoinRequest[]>(
          `/projects/${projectId}/join-requests`,
          { params: { ...params, status: 'pending' } },
        )
      : await apiClient.get<JoinRequest[]>('/organizations/me/join-requests', {
          params: { ...params, organization_id: organizationId },
        })
    const found = data.find((request) => request.id === requestId)
    if (found) return found
    if (data.length < REQUEST_LOOKUP_PAGE_SIZE) return null
  }
  return null
}
