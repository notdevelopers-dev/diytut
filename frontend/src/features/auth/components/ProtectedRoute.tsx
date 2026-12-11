import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { useAuth } from '@/features/auth/hooks'

interface ProtectedRouteProps {
  children?: ReactNode
  /**
   * Чи вимагається заповнена анкета (isProfileComplete).
   * За замовчуванням true: якщо анкету не заповнено, редиректить на /register/complete.
   * Для самого маршруту /register/complete слід передавати false, щоб уникнути циклічного редиректу.
   */
  requireProfileComplete?: boolean
}

/**
 * Охоронець маршрутів для захищених сторінок (наприклад, /profile).
 *
 * Логіка поведінки:
 * 1. Якщо /auth/me відповів помилкою, але не 401 (429, 5xx, мережа) -> показує повтор, а не
 *    /login: сесія, можливо, дійсна. AdminRoute і OrgRoute загортають цей компонент, тож теж.
 * 2. Якщо користувач не увійшов у систему -> перенаправляє на /login і передає в state.from
 *    поточну адресу (шлях, ?query і #hash). LoginPage віддає її бекенду як ?next=, і після
 *    входу через Google користувач повертається на цю сторінку.
 * 3. Якщо користувач увійшов, але ще не заповнив обов'язкову анкету -> перенаправляє на /register/complete.
 * 4. Якщо все гаразд -> рендерить дочірні компоненти або `<Outlet />`.
 */
export const ProtectedRoute = ({
  children,
  requireProfileComplete = true,
}: ProtectedRouteProps) => {
  const {
    isLoading,
    isUnknown,
    isFetching,
    isAuthenticated,
    isProfileComplete,
    refresh,
  } = useAuth()
  const location = useLocation()

  // 1. Невідомо, чи увійшов: перехід на /login «розлогінив» би того, чия сесія дійсна
  if (isUnknown) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-12">
        <RetryNotice
          message="Не вдалося перевірити вхід."
          onRetry={() => void refresh()}
          isRetrying={isFetching}
        />
      </div>
    )
  }

  // Поки /auth/me не відповів, нікуди не редиректимо
  if (isLoading) return null

  // 2. Не авторизований (401) -> на /login
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  // 3. Авторизований, але анкета не завершена -> на /register/complete
  if (requireProfileComplete && !isProfileComplete) {
    return (
      <Navigate to="/register/complete" state={{ from: location }} replace />
    )
  }

  return children ? <>{children}</> : <Outlet />
}

export default ProtectedRoute
