import { apiClient } from '@/lib/api-client'
import type { Page } from '@/types/common'
import type { JoinRequest } from '@/types/organization'
import type {
  ApplicantDeckPage,
  Invitation,
  InvitationAcceptResult,
  MatchFeedPage,
  MyInvitation,
  SentInvitation,
  VolunteerDeckPage,
} from './types'

/**
 * Скільки карток колоди за раз (ліміт бекенду — 20). Наступну порцію беремо, коли
 * лишається кілька карток, тож на кожен свайп припадає лише запит самої дії.
 */
export const DECK_PAGE_SIZE = 20

/** Скільки запрошень у списку за раз (ліміт бекенду — 100) */
export const INVITATIONS_PAGE_SIZE = 20

// ——— Волонтер ———

/**
 * Стрічка проєктів для волонтера: ті, на які він може подати заявку, без уже
 * пропущених, поданих і тих, куди його запросили. Спершу його місто, потім онлайн.
 */
export const fetchProjectFeed = async (): Promise<MatchFeedPage> => {
  const { data } = await apiClient.get<MatchFeedPage>('/matching/feed', {
    params: { limit: DECK_PAGE_SIZE },
  })
  return data
}

/** Свайп праворуч у стрічці: заявка на проєкт без супровідного листа */
export const applyToProject = async (
  projectId: number,
): Promise<JoinRequest> => {
  const { data } = await apiClient.post<JoinRequest>(
    `/projects/${projectId}/join-requests`,
    { message: null },
  )
  return data
}

/** Свайп ліворуч: проєкт більше не показується в стрічці */
export const skipProject = async (projectId: number): Promise<void> => {
  await apiClient.post(`/matching/feed/${projectId}/skip`)
}

/** Повернути в стрічку всі пропущені проєкти */
export const resetProjectSkips = async (): Promise<void> => {
  await apiClient.delete('/matching/feed/skips')
}

/** Запрошення волонтеру, нові першими, з тими, на які вже відповіли */
export const fetchMyInvitations = async (
  offset: number,
): Promise<Page<MyInvitation>> => {
  const { data } = await apiClient.get<Page<MyInvitation>>(
    '/matching/invitations',
    { params: { limit: INVITATIONS_PAGE_SIZE, offset } },
  )
  return data
}

/** Прийняти запрошення: волонтер одразу стає учасником (схвалена заявка) */
export const acceptInvitation = async (
  invitationId: number,
): Promise<InvitationAcceptResult> => {
  const { data } = await apiClient.post<InvitationAcceptResult>(
    `/matching/invitations/${invitationId}/accept`,
  )
  return data
}

/** Відхилити запрошення; організація про це сповіщення не отримує */
export const declineInvitation = async (
  invitationId: number,
): Promise<Invitation> => {
  const { data } = await apiClient.post<Invitation>(
    `/matching/invitations/${invitationId}/decline`,
  )
  return data
}

// ——— Організація ———

/**
 * Колода заявок, що чекають розгляду: на вступ і на проєкти, які ще не почалися, давніші
 * першими. afterId — курсор: заявки після цієї (відкладені «на потім» не повертаються).
 */
export const fetchApplicantDeck = async (
  organizationId: number,
  projectId: number | null,
  afterId: number | null,
): Promise<ApplicantDeckPage> => {
  const { data } = await apiClient.get<ApplicantDeckPage>(
    `/matching/organizations/${organizationId}/applicants`,
    {
      params: {
        limit: DECK_PAGE_SIZE,
        ...(projectId ? { project_id: projectId } : {}),
        ...(afterId ? { after_id: afterId } : {}),
      },
    },
  )
  return data
}

/**
 * Волонтери, відкриті до запрошень, для проєкту: повнолітні, що підходять за рівнем і ще
 * не подавали заявки, не запрошені й не пропущені. Спершу з міста проєкту
 */
export const fetchVolunteerDeck = async (
  projectId: number,
): Promise<VolunteerDeckPage> => {
  const { data } = await apiClient.get<VolunteerDeckPage>(
    `/matching/projects/${projectId}/volunteers`,
    { params: { limit: DECK_PAGE_SIZE } },
  )
  return data
}

/** Свайп праворуч: запрошення на проєкт із необов'язковим листом (до 1000 символів) */
export const createInvitation = async (
  projectId: number,
  userId: number,
  message: string,
): Promise<Invitation> => {
  const { data } = await apiClient.post<Invitation>(
    `/matching/projects/${projectId}/invitations`,
    { user_id: userId, message: message.trim() || null },
  )
  return data
}

/** Свайп ліворуч: волонтер більше не показується для цього проєкту */
export const skipVolunteer = async (
  projectId: number,
  userId: number,
): Promise<void> => {
  await apiClient.post(
    `/matching/projects/${projectId}/volunteers/${userId}/skip`,
  )
}

/** Повернути пропущених волонтерів проєкту */
export const resetVolunteerSkips = async (projectId: number): Promise<void> => {
  await apiClient.delete(`/matching/projects/${projectId}/volunteer-skips`)
}

/** Надіслані на проєкт запрошення, нові першими */
export const fetchSentInvitations = async (
  projectId: number,
  offset: number,
): Promise<Page<SentInvitation>> => {
  const { data } = await apiClient.get<Page<SentInvitation>>(
    `/matching/projects/${projectId}/invitations`,
    { params: { limit: INVITATIONS_PAGE_SIZE, offset } },
  )
  return data
}
