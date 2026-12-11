import { useLocation, useSearchParams } from 'react-router-dom'
import { Logo } from '@/components/ui/Logo'

/**
 * Куди повернутися після входу, якщо це шлях цього сайту, інакше null. Те саме перевіряє
 * бекенд (safe_next_path у app/routers/auth.py): один «/» на початку і без «\» (адресу
 * «//host» чи «/\host» браузер відкрив би на іншому сайті), без пробілів і керівних символів
 * (табуляцію й перенос рядка браузер вирізає, і «/\t/host» стає «//host»), не довше
 * MAX_NEXT_LENGTH і не /api, /login чи /register: після входу ці сторінки нічого не дадуть.
 */
const MAX_NEXT_LENGTH = 2000

const safeNextPath = (value: string | null) =>
  value !== null &&
  value.length <= MAX_NEXT_LENGTH &&
  /^\/(?![/\\])/.test(value) &&
  // oxlint-disable-next-line no-control-regex -- керівні символи тут і шукаємо
  !/[\\\s\u0000-\u001f\u007f]/.test(value) &&
  !/^\/(?:api|login|register)(?:[/?#]|$)/.test(value)
    ? value
    : null

/** Адреса зі state.from, куди ProtectedRoute відправив гостя: шлях, ?query і #hash */
const pathFromState = (state: unknown) => {
  const from: unknown =
    typeof state === 'object' && state !== null && 'from' in state
      ? state.from
      : null
  if (typeof from !== 'object' || from === null) return null
  const { pathname, search, hash } = from as Record<string, unknown>
  return typeof pathname === 'string'
    ? `${pathname}${typeof search === 'string' ? search : ''}${typeof hash === 'string' ? hash : ''}`
    : null
}

export const LoginPage = () => {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  // Сторінка, звідки відправили на вхід: від ProtectedRoute (state.from) чи з адреси
  // ?next= (перехоплювач 401 у api-client робить повне перезавантаження, і state губиться)
  const next =
    safeNextPath(pathFromState(location.state)) ??
    safeNextPath(searchParams.get('next'))
  // Бекенд веде сюди з ?error=google, коли вхід через Google скасовано чи не вдався або
  // пошту акаунта Google не підтверджено
  const hasGoogleError = searchParams.get('error') === 'google'

  const handleGoogleSignIn = () => {
    // Бекенд веде на Google і після входу ставить httpOnly cookie сесії; наявного
    // користувача потім повертає на next, нового — на /register/complete
    window.location.href = next
      ? `/api/auth/google/login?${new URLSearchParams({ next }).toString()}`
      : '/api/auth/google/login'
  }

  return (
    <div className="relative flex min-h-screen w-full flex-col justify-between bg-[#F7FBFF] overflow-x-hidden">
      {/* Верхня частина: Логотип і стрічка "Реєстрація" */}
      <div className="w-full">
        <div className="px-8 pt-6 pb-4">
          <Logo />
        </div>

        <div className="flex h-16 w-full items-center justify-center border-y border-info bg-cream">
          <h1 className="m-0 text-3xl font-normal text-black md:text-5xl font-head">
            Реєстрація
          </h1>
        </div>
      </div>

      {/* Центральна частина: Кнопка "Продовжити через Google" */}
      <div className="my-auto flex w-full flex-col items-center justify-center px-4 py-12">
        {hasGoogleError && (
          <p
            role="alert"
            className="mb-6 w-full max-w-[348px] rounded-xl border border-danger/40 bg-white px-4 py-3 text-center text-sm text-black"
          >
            Не вдалося увійти через Google: вхід скасовано або пошту акаунта не
            підтверджено. Спробуйте ще раз або оберіть інший акаунт Google.
          </p>
        )}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          className="flex h-16 w-full max-w-[348px] cursor-pointer items-center justify-center gap-3.5 rounded-xl border-none bg-[#DCECFF] px-4 shadow-[0px_3px_4px_0px_rgba(26,44,74,0.25)] transition-all hover:bg-[#cde2fe] active:scale-[0.98]"
        >
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center">
            <svg width="34" height="34" viewBox="0 0 48 48">
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
          </div>
          <span className="text-base font-normal text-black">
            Продовжити через Google
          </span>
        </button>
      </div>

      {/* Нижня декоративна смужка */}
      <div className="h-14 w-full bg-[#DCECFF] border-t-2 border-info" />
    </div>
  )
}

export default LoginPage
