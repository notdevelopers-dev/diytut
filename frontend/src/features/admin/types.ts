import type { OrgStatus } from '@/types/common'
import type { Project, ProjectStatus } from '@/types/project'

/** Входи за один день (app.schemas.admin.DailyLogins) */
export interface DailyLogins {
  date: string
  logins: number
  unique_users: number
}

/** GET /api/admin/stats/logins (app.schemas.admin.LoginStats) */
export interface LoginStats {
  date_from: string
  date_to: string
  /** Часовий пояс, за яким бекенд ділить входи на дні */
  timezone: string
  total_logins: number
  unique_users: number
  /** Кожен день періоду, зокрема дні без входів */
  days: DailyLogins[]
  /** Лише для періоду з одного дня: 24 години (за timezone), інакше null */
  hours: HourlyLogins[] | null
}

/** Входи за одну годину доби (app.schemas.admin.HourlyLogins) */
export interface HourlyLogins {
  /** 0 — з 00:00 до 01:00 */
  hour: number
  logins: number
  unique_users: number
}

/**
 * Заявка на створення організації (app.schemas.admin.OrganizationRequest),
 * лише поля, які показує адмін-панель
 */
export interface OrganizationRequest {
  id: number
  name: string
  /** Пошта організації: її домен порівнюється з сайтом (email_domain_matches_website) */
  email: string
  edrpou: string | null
  /** Сайт і соцмережі допомагають перевірити організацію; посилання лише http(s) */
  website: string | null
  social_links: string[]
  /**
   * Підказка для перевірки: домен пошти організації збігається з доменом сайту (піддомени
   * теж). null — сайту немає; безкоштовна пошта (gmail.com тощо) не збігається ні з яким
   */
  email_domain_matches_website: boolean | null
  status: OrgStatus
  created_at: string
  /** Коли востаннє подано на перевірку: після повторної подачі — її час */
  submitted_at: string
  review_comment: string | null
  /** Причина блокування; null, якщо організацію не заблоковано */
  blocked_reason: string | null
  /** Хто подав заявку: щоб адміністратор міг зв'язатися з ним */
  creator: {
    email: string
    first_name: string | null
    last_name: string
    phone: string
  }
}

/** GET /api/admin/organizations (app.schemas.admin.OrganizationRequestPage) */
export interface OrganizationRequestPage {
  items: OrganizationRequest[]
  /** Скільки всього заявок під фільтром */
  total: number
}

/** Тіло POST /api/admin/organizations/:id/review; коментар обов'язковий при відхиленні */
export interface OrganizationReview {
  decision: 'approved' | 'rejected'
  comment: string | null
}

/** Тіло блокування організації, приховування й видалення проєкту: причину отримає організація */
export interface ModerationRequest {
  reason: string
}

/** Тіло розблокування організації й повернення проєкту: коментар необов'язковий */
export interface ModerationRevert {
  reason: string | null
}

/**
 * Статус проєкту в адмінці (app.models.project.ProjectStatusEnum): ще й прихований
 * адміністратором, якого немає в публічних списках
 */
export type AdminProjectStatus = ProjectStatus | 'hidden'

/**
 * Проєкт у GET /api/admin/projects (app.schemas.admin.AdminProjectListItem): адміністратор
 * бачить точні час і місце, причину приховування й організацію зі статусом
 */
export interface AdminProject extends Omit<Project, 'status' | 'description'> {
  status: AdminProjectStatus
  /** У чернетці може бути порожнім */
  description: string | null
  published_at: string | null
  updated_at: string
  /** Причина приховування; null, якщо проєкт не приховано */
  hidden_reason: string | null
  /**
   * Чи можна приховати проєкт. Окремо від status, бо той з урахуванням часу:
   * опублікований проєкт, подія якого минула, приходить як completed, а приховати його можна
   */
  can_hide: boolean
  /** Адреса обкладинки, яку роздає nginx; null — фото немає */
  cover_url: string | null
  organization: {
    id: number
    name: string
    status: OrgStatus
  }
}

/** GET /api/admin/projects (app.schemas.admin.AdminProjectPage) */
export interface AdminProjectPage {
  items: AdminProject[]
  /** Скільки всього проєктів під фільтром */
  total: number
}

/** Спосіб входу (app.models.LoginMethodEnum) */
export type LoginMethod = 'google' | 'registration' | 'dev'

/**
 * Один успішний вхід (app.schemas.admin.LoginEventRead). Невдалі спроби бекенд
 * не записує, тож статусу немає: кожен запис — успішний вхід
 */
export interface LoginEvent {
  id: number
  created_at: string
  method: LoginMethod
  /** Порожній у входах до появи цього поля */
  ip: string | null
  /** null, якщо акаунт уже видалено */
  user: {
    id: number
    email: string
    first_name: string | null
    last_name: string
    platform_role: 'user' | 'admin'
  } | null
}

/** GET /api/admin/stats/logins/recent (app.schemas.admin.LoginEventPage) */
export interface LoginEventPage {
  items: LoginEvent[]
  total: number
}

/** Рішення щодо організації, що потребує вікна з причиною */
export type OrganizationDecision = 'reject' | 'block' | 'unblock'

/** Рішення щодо проєкту; кожне — з причиною */
export type ProjectDecision = 'hide' | 'unhide' | 'photo' | 'delete'
