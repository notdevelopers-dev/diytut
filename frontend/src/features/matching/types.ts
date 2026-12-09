import type { VolunteerCard } from '@/features/volunteers/types'
import type { JoinRequest } from '@/types/organization'
import type { Project } from '@/types/project'

/**
 * Картка проєкту для волонтера в стрічці й запрошеннях (MatchProjectRead): поля каталогу,
 * організація й зайняті місця (вільних — capacity - accepted_count). Організація
 * вбудована, тож картці не потрібен окремий запит.
 */
export interface MatchProject extends Project {
  organization: { id: number; name: string }
  accepted_count: number
}

/** GET /api/matching/feed: проєкти для свайпів і скільки їх ще (разом з items) */
export interface MatchFeedPage {
  items: MatchProject[]
  total: number
}

/** Проєкт заявки в колоді організації: її учасники бачать точний час (R-22) */
export interface ApplicantProject {
  id: number
  title: string
  is_online: boolean
  city_id: number | null
  capacity: number
  accepted_count: number
  starts_at: string | null
  ends_at: string | null
  starts_on: string | null
  ends_on: string | null
  details_hidden: boolean
}

/** Заявка в колоді організації (ApplicantDeckItem) */
export interface ApplicantDeckItem {
  join_request: JoinRequest
  volunteer: VolunteerCard
  /** null — заявка на вступ до організації */
  project: ApplicantProject | null
}

/** GET /api/matching/organizations/{id}/applicants; total — без урахування курсору */
export interface ApplicantDeckPage {
  items: ApplicantDeckItem[]
  total: number
}

/** GET /api/matching/projects/{id}/volunteers: волонтери, відкриті до запрошень */
export interface VolunteerDeckPage {
  items: VolunteerCard[]
  total: number
}

export type InvitationStatus = 'pending' | 'accepted' | 'declined'

/** InvitationRead */
export interface Invitation {
  id: number
  project_id: number
  organization_id: number
  user_id: number
  message: string | null
  status: InvitationStatus
  responded_at: string | null
  created_at: string
}

/** Надіслане запрошення в списку проєкту для організації */
export interface SentInvitation extends Invitation {
  volunteer: VolunteerCard
}

/** Запрошення для волонтера: проєкт з організацією й чи можна ще відповісти */
export interface MyInvitation extends Invitation {
  project: MatchProject
  /** Чекає на відповідь, а проєкт ще приймає учасників */
  can_respond: boolean
}

/** POST /api/matching/invitations/{id}/accept: запрошення й схвалена заявка */
export interface InvitationAcceptResult extends Invitation {
  join_request: JoinRequest
}
