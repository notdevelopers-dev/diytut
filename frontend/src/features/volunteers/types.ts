import type { ExperienceLevel } from '@/types/project'

/**
 * Картка волонтера для організації (GET /api/users/{id}/card, VolunteerCardRead):
 * без контактів, дати народження й біографії
 */
export interface VolunteerCard {
  id: number
  first_name: string | null
  last_name: string
  nickname: string | null
  city: { id: number; name: string; region: string } | null
  experience_level: ExperienceLevel
  /** Decimal рядком, напр. "12.50" */
  confirmed_hours: string
  /** Оцінка відгуків організацій про волонтера; `null`, якщо відгуків немає */
  average_rating: number | null
  reviews_count: number
}

/** Відгук організації про волонтера (VolunteerFeedbackItem) */
export interface VolunteerFeedback {
  id: number
  attendance_id: number
  /** 1–5 */
  rating: number
  comment: string | null
  created_at: string
  project: { id: number; title: string }
  organization: { id: number; name: string }
}

/** GET /api/users/{id}/feedbacks (VolunteerFeedbackPage) */
export interface VolunteerFeedbackPage {
  average_rating: number | null
  total: number
  items: VolunteerFeedback[]
}

/** Яку заявку шукати для кнопок рішення на картці волонтера */
export interface PendingRequestLookup {
  requestId: number
  /** Заявка на проєкт; `null` — заявка на вступ до організації */
  projectId: number | null
  /** Організація, від імені якої переглядають заявки на вступ */
  organizationId: number | undefined
}
