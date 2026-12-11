import type { JoinRequest, JoinRequestStatus } from '@/types/organization'

/** Рівень досвіду (app.models.experience.ExperienceLevelEnum), від нижчого до вищого */
export type ExperienceLevel =
  'novice' | 'interested' | 'amateur' | 'experienced' | 'pro'

/** Сфера проєкту (app.models.project.ProjectCategoryEnum): сталий набір для фільтра */
export type ProjectCategory =
  | 'ecology'
  | 'education'
  | 'children'
  | 'idp'
  | 'military'
  | 'veterans'
  | 'medicine'
  | 'mental_health'
  | 'disability'
  | 'animals'
  | 'elderly'
  | 'social'
  | 'humanitarian'
  | 'fundraising'
  | 'legal'
  | 'culture'
  | 'sports'
  | 'tech'
  | 'media'
  | 'rebuild'
  | 'other'

/** Елемент GET /api/categories: ключ і назва українською */
export interface CategoryItem {
  key: ProjectCategory
  name: string
}

/**
 * Статус проєкту (app.models.project.ProjectStatusEnum). hidden — приховав адміністратор
 * платформи; такий проєкт бачать лише учасники організації (кабінет)
 */
export type ProjectStatus =
  'draft' | 'published' | 'completed' | 'cancelled' | 'hidden'

/** Елемент GET /api/projects (app.schemas.projects.ProjectListItem) */
export interface Project {
  id: number
  organization_id: number
  title: string
  description: string
  city_id: number | null
  status: ProjectStatus
  created_at: string
  /** Точні час і адреса (R-22): null, якщо приховані від користувача (details_hidden) */
  starts_at: string | null
  ends_at: string | null
  /** Дні початку й кінця за київським часом (YYYY-MM-DD): їх бачать усі */
  starts_on: string | null
  ends_on: string | null
  /** true — точні час і адресу бачать лише учасники організації й прийняті волонтери */
  details_hidden: boolean
  is_online: boolean
  address: string | null
  capacity: number | null
  /** Decimal на бекенді приходить у JSON рядком, напр. "4.5" */
  volunteer_hours: string | null
  is_adult_only: boolean
  experience_level: ExperienceLevel
  /** 1–2 сфери */
  categories: ProjectCategory[]
  /** Хештеги без «#», уже нормалізовані бекендом */
  tags: string[]
  /** Обкладинка (R-13): відносна адреса на кшталт /media/projects/<uuid>.webp; null — без фото */
  cover_url: string | null
  /** Причина приховування адміністратором; лише в кабінеті організації, інакше null */
  hidden_reason?: string | null
}

/**
 * Проєкт у каталозі GET /api/projects (app.schemas.projects.CatalogProjectItem): назва
 * організації для картки приходить разом із ним
 */
export interface CatalogProject extends Project {
  organization: { id: number; name: string }
}

/** Підказка хештегу з GET /api/projects/tags (app.schemas.projects.TagSuggestion) */
export interface TagSuggestion {
  tag: string
  /** Скільки проєктів каталогу мають цей хештег */
  projects_count: number
}

/** Стан кнопки на картці (app.schemas.join_requests.ProjectJoinRequestStatusRead) */
export interface ProjectJoinRequestStatus
  extends JoinRequest, ProjectCancelWindow {
  /**
   * Лише для відхиленої заявки: коли закінчиться пауза й можна подати нову (ISO).
   * `null` — повторна заявка неможлива
   */
  can_reapply_at: string | null
}

/**
 * Власна заявка волонтера з GET /api/users/me/project-requests (MyProjectJoinRequestRead)
 * разом із коротким описом проєкту. Точний час — лише після схвалення (R-22)
 */
export interface MyProjectJoinRequest extends JoinRequest, ProjectCancelWindow {
  project: {
    id: number
    organization_id: number
    title: string
    status: ProjectStatus
    is_online: boolean
    city_id: number | null
    starts_at: string | null
    ends_at: string | null
    starts_on: string | null
    ends_on: string | null
    details_hidden: boolean
  }
}

/** GET /api/projects/{id} (app.schemas.projects.ProjectRead): ще й зайняті місця */
export interface ProjectDetail extends Project {
  /** Скільки місць зайнято схваленими заявками; вільних — capacity - accepted_count */
  accepted_count: number
  /** Чому організація скасувала проєкт; null, якщо його не скасовано */
  cancel_reason: string | null
  /** Коли проєкт скасовано (ISO); null, якщо його не скасовано */
  cancelled_at: string | null
}

/** Заявка на проєкт у кабінеті організації (ProjectJoinRequestRead) */
export interface ProjectJoinRequest extends JoinRequest {
  user: {
    id: number
    first_name: string | null
    last_name: string
    nickname: string | null
    city_id: number | null
    /** Decimal на бекенді приходить у JSON рядком, напр. "12.5" */
    confirmed_hours: string
    experience_level: ExperienceLevel
  }
}

/** GET /api/projects/{id}/join-requests/page (ProjectJoinRequestPage) */
export interface ProjectJoinRequestPage {
  items: ProjectJoinRequest[]
  /** Скільки заявок під статусом і пошуком */
  total: number
  /** Скільки заявок у кожному статусі, без урахування пошуку */
  counts: Record<JoinRequestStatus, number>
}

/**
 * Чи можна скасувати заявку на проєкт (issue #58): на розгляді — до початку події,
 * схвалену — не пізніше ніж за годину до нього. Є в GET /projects/{id}/my-request-status,
 * /projects/my-request-statuses і /users/me/project-requests.
 */
export interface ProjectCancelWindow {
  /** Чи можна скасувати зараз (на момент відповіді) */
  can_cancel: boolean
  /** Лише для схваленої: до якого часу (ISO); для заявки на розгляді — null (R-22) */
  cancel_deadline: string | null
}

/** Запис про підтверджену участь (app.schemas.attendances.AttendanceRead) */
export interface Attendance {
  id: number
  project_id: number
  user_id: number | null
  /** Decimal на бекенді приходить рядком, напр. "2.50"; "0.00" — волонтер не прийшов */
  hours: string
  confirmed_by: number | null
  confirmed_at: string
  updated_at: string
}

/**
 * Схвалений учасник проєкту й стан його участі
 * (GET /api/projects/{id}/attendances, ProjectParticipantAttendanceRead)
 */
export interface ProjectParticipantAttendance {
  user: {
    id: number
    first_name: string | null
    last_name: string
    nickname: string | null
    city_id: number | null
  }
  /** null — участь ще не підтверджено */
  attendance: Attendance | null
  /** Чи залишила організація відгук про волонтера за цю участь */
  has_volunteer_feedback: boolean
}
