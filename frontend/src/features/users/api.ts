import { apiClient } from '@/lib/api-client'
import type { ExperienceLevel } from '@/types/project'

export type Gender = 'prefer_not_to_say' | 'female' | 'male'

export interface ProfileCity {
  id: number
  name: string
  region: string
}

/** Відповідь GET /api/users/me — UserProfileRead із бекенду */
export interface VolunteerProfile {
  id: number
  email: string
  first_name: string
  last_name: string
  patronymic: string | null
  nickname: string
  phone: string
  birth_date: string
  gender: Gender
  city_id: number
  bio: string | null
  platform_role: 'user' | 'admin'
  /** Згода батьків, дана під час реєстрації: без неї бекенд не прийме вік до 18 */
  parental_consent: boolean
  city: ProfileCity | null
  /** Сума підтверджених годин (Decimal рядком, напр. "52.50"), R-26 */
  confirmed_hours: string
  /** Рівень досвіду за сумою годин (R-27) */
  experience_level: ExperienceLevel
  /** Наступний рівень; `null` на найвищому */
  next_level: ExperienceLevel | null
  /** Скільки годин бракує до наступного рівня; `null` на найвищому */
  hours_to_next_level: string | null
  /**
   * Відкритий до запрошень: організації бачать картку волонтера в підборі й можуть
   * запросити його на проєкт. Лише для повнолітніх; є тільки в GET /users/me
   */
  open_to_offers: boolean
}

/** Рядок історії участі (MyAttendanceRead): години за проєкт; 0 — не прийшов */
export interface MyAttendance {
  id: number
  hours: string
  confirmed_at: string
  updated_at: string
  project: { id: number; organization_id: number; title: string }
  /** Чи залишив волонтер відгук про проєкт за цю участь */
  has_project_feedback: boolean
}

/** GET /api/users/me/hours (MyHoursRead): баланс, рівень і сторінка історії */
export interface MyHours {
  confirmed_hours: string
  experience_level: ExperienceLevel
  next_level: ExperienceLevel | null
  hours_to_next_level: string | null
  total: number
  items: MyAttendance[]
}

/** Скільки записів історії участі показувати за раз */
export const MY_HOURS_PAGE_SIZE = 10

/** Баланс годин і історія участі, найновіші записи першими */
export const fetchMyHours = async (offset: number): Promise<MyHours> => {
  const { data } = await apiClient.get<MyHours>('/users/me/hours', {
    params: { limit: MY_HOURS_PAGE_SIZE, offset },
  })
  return data
}

/**
 * Участь волонтера в одному проєкті (з тієї самої історії, відфільтрованої на бекенді):
 * сторінці проєкту так видно, чи можна залишити відгук; `null` — участь ще не підтверджено
 */
export const fetchMyProjectAttendance = async (
  projectId: number,
): Promise<MyAttendance | null> => {
  const { data } = await apiClient.get<MyHours>('/users/me/hours', {
    params: { project_id: projectId, limit: 1 },
  })
  return data.items[0] ?? null
}

/**
 * Тіло PATCH /api/users/me — UserUpdate із бекенду: часткове оновлення,
 * але передані поля не можуть бути null (крім bio). Надсилаємо лише те,
 * що може змінити волонтер: електронна пошта та роль тут не редагуються.
 */
export interface VolunteerProfileUpdate {
  first_name: string
  last_name: string
  nickname: string
  phone: string
  birth_date: string
  gender: Gender
  city_id: number
  bio: string | null
}

export const getMyProfile = async (): Promise<VolunteerProfile> => {
  const response = await apiClient.get<VolunteerProfile>('/users/me')
  return response.data
}

/**
 * Увімкнути чи вимкнути «Відкритий до запрошень» окремо від анкети. Неповнолітньому
 * бекенд відповідає open_to_offers_adults_only
 */
export const setOpenToOffers = async (
  value: boolean,
): Promise<VolunteerProfile> => {
  const response = await apiClient.patch<VolunteerProfile>('/users/me', {
    open_to_offers: value,
  })
  return response.data
}

export const updateMyProfile = async (
  data: VolunteerProfileUpdate,
): Promise<VolunteerProfile> => {
  const response = await apiClient.patch<VolunteerProfile>('/users/me', data)
  return response.data
}

/** Елемент GET /api/users/me/projects (MyProjectRead) */
export interface MyProject {
  project: {
    id: number
    title: string
    status: 'draft' | 'published' | 'completed' | 'cancelled'
    is_online: boolean
    city_id: number | null
    starts_at: string | null
    ends_at: string | null
    /** Дні події за київським часом (YYYY-MM-DD) */
    starts_on: string | null
    ends_on: string | null
    organization: { id: number; name: string }
  }
  /** Нараховані години (Decimal рядком); `null`, доки організатор не підтвердив участь */
  hours: string | null
}

/** Скільки завершених проєктів показувати за раз */
export const MY_PROJECTS_PAGE_SIZE = 10

/**
 * Завершені проєкти волонтера: подія скінчилася, а заявку схвалено чи нараховано
 * години (неявки з 0 годин сюди не потрапляють). Загальної кількості бекенд не
 * віддає, тож беремо на одну більше, щоб знати, чи є що довантажити.
 */
export const fetchMyCompletedProjects = async (
  offset: number,
): Promise<{ items: MyProject[]; hasMore: boolean }> => {
  const { data } = await apiClient.get<MyProject[]>('/users/me/projects', {
    params: { status: 'completed', limit: MY_PROJECTS_PAGE_SIZE + 1, offset },
  })
  return {
    items: data.slice(0, MY_PROJECTS_PAGE_SIZE),
    hasMore: data.length > MY_PROJECTS_PAGE_SIZE,
  }
}
