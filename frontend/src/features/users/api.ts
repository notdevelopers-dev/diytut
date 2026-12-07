import { apiClient } from '@/lib/api-client'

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
