import { useCallback } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getErrorStatus } from '@/lib/errors'
import { removeUserScopedQueries } from '@/lib/query-client'
import { fetchMe, logoutRequest, registerUser } from './api'
import type { MeResponse } from './api'
import type { Role, User } from './types'

export const AUTH_ME_QUERY_KEY = ['auth', 'me'] as const

const toUser = (me: MeResponse): User => {
  if (me.status === 'registration_required') {
    // Увійшов через Google, але анкету ще не заповнив
    return {
      email: me.email,
      firstName: me.first_name ?? undefined,
      lastName: me.last_name ?? undefined,
      role: 'volunteer',
      isProfileComplete: false,
    }
  }
  const u = me.user
  return {
    id: String(u.id),
    name: `${u.first_name} ${u.last_name}`,
    firstName: u.first_name,
    lastName: u.last_name,
    nickname: u.nickname,
    email: u.email,
    phone: u.phone,
    dateOfBirth: u.birth_date,
    gender: u.gender,
    bio: u.bio ?? undefined,
    role: u.platform_role === 'admin' ? 'admin' : 'volunteer',
    isProfileComplete: true,
    organization: me.organization
      ? {
          id: me.organization.id,
          name: me.organization.name,
          role: me.organization.role,
          status: me.organization.status,
          avatar: me.organization.avatar,
          roleId: me.organization.role_id,
          roleName: me.organization.role_name,
          permissions: me.organization.permissions,
        }
      : null,
  }
}

/**
 * Поточний користувач із GET /auth/me (сесія живе в httpOnly cookie, тож стан
 * беремо лише з бекенду). `null` означає «не увійшов» (401); `undefined` після помилки —
 * «невідомо» (див. AuthState.isUnknown).
 */
export const useCurrentUser = () =>
  useQuery({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: async (): Promise<User | null> => {
      try {
        return toUser(await fetchMe())
      } catch (err: unknown) {
        // 401: не увійшов (або сесія скінчилась). Інші помилки лишають попередні дані
        if (getErrorStatus(err) === 401) return null
        throw err
      }
    },
    retry: 1,
  })

export const useRegister = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: registerUser,
    // Бекенд замінив cookie `registration` на `session`: оновлюємо стан із /auth/me
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY }),
  })
}

export const useLogout = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: logoutRequest,
    onMutate: () => {
      // Користувача прибираємо одразу, не чекаючи відповіді, разом із його даними
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, null)
      removeUserScopedQueries(queryClient)
    },
    onError: (error: unknown) => {
      console.error('Помилка під час виходу:', error)
    },
  })
}

export interface AuthState {
  user: User | null
  role: Role | null
  /** Поки чекаємо на першу відповідь /auth/me */
  isLoading: boolean
  /**
   * /auth/me відповів помилкою, але не 401 (429 від nginx, 5xx, мережа), і даних про вхід
   * ще немає: сесія, можливо, дійсна. Це не «не увійшов», тож охоронці маршрутів пропонують
   * повторити замість переходу на /login, а шапка не показує «Увійти». Лишається true і під
   * час повтору (refresh), доки /auth/me не відповість
   */
  isUnknown: boolean
  /** Запит /auth/me у дорозі (зокрема повтор після помилки) */
  isFetching: boolean
  isAuthenticated: boolean
  isProfileComplete: boolean
  /** Повторно запитує /auth/me (наприклад, після створення організації) */
  refresh: () => Promise<void>
  logout: () => void
}

export const useAuth = (): AuthState => {
  const { data, isLoading, isFetching, errorUpdateCount, refetch } =
    useCurrentUser()
  const { mutate: logoutMutate } = useLogout()
  const user = data ?? null
  // Не isError: повтор без даних повертає запит у стан pending, а лічильник помилок лишається
  const isUnknown = data === undefined && errorUpdateCount > 0

  const refresh = useCallback(async () => {
    await refetch()
  }, [refetch])

  const logout = useCallback(() => logoutMutate(), [logoutMutate])

  return {
    user,
    role: user?.role ?? null,
    isLoading,
    isUnknown,
    isFetching,
    isAuthenticated: user !== null,
    isProfileComplete: Boolean(user?.isProfileComplete),
    refresh,
    logout,
  }
}
