import { apiClient } from '@/lib/api-client'
import type { OrgRole, OrgStatus } from '@/types/common'
import type { OrgAvatar, OrgPermission } from '@/types/organization'

// Відповідь GET /api/auth/me (app.routers.auth)
export type MeResponse =
  | {
      status: 'authenticated'
      user: {
        id: number
        email: string
        first_name: string
        last_name: string
        nickname: string
        phone: string
        birth_date: string
        gender: 'male' | 'female' | 'prefer_not_to_say'
        bio: string | null
        platform_role: 'user' | 'admin'
      }
      // Організація користувача або null
      organization?: {
        id: number
        name: string
        status: OrgStatus
        avatar: OrgAvatar
        role: OrgRole | null
        role_id: number
        role_name: string
        permissions: OrgPermission[]
      } | null
    }
  | {
      status: 'registration_required'
      email: string
      first_name: string | null
      last_name: string | null
    }

/** Контракт запиту реєстрації (app.schemas.users.RegistrationRequest) */
export interface RegistrationPayload {
  first_name: string
  last_name: string
  nickname: string | null
  phone: string
  birth_date: string
  gender: 'prefer_not_to_say' | 'female' | 'male'
  city_id: number
  bio: string | null
  /** Згода батьків чи опікунів: обов'язкова для 14–17 років (R-06) */
  parental_consent: boolean
  /** Згоди з умовами користування й на обробку персональних даних: обов'язкові (R-05) */
  terms_consent: boolean
  personal_data_consent: boolean
}

export const fetchMe = async (): Promise<MeResponse> => {
  const { data } = await apiClient.get<MeResponse>('/auth/me')
  return data
}

export const registerUser = async (payload: RegistrationPayload) => {
  await apiClient.post('/auth/register', payload)
}

export const logoutRequest = async () => {
  await apiClient.post('/auth/logout')
}
