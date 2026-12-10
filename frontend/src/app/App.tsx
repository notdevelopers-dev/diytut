import {
  createBrowserRouter,
  RouterProvider,
  useRouteError,
} from 'react-router-dom'
import { Providers } from '@/app/providers'
import { AppRoutes } from '@/app/router'

/**
 * Помилку рендеру сторінки передаємо далі, у спільний ErrorBoundary з providers.tsx: інакше
 * data router показав би власну технічну сторінку помилки
 */
const RethrowRouteError = () => {
  throw useRouteError()
}

/**
 * Data router, а не BrowserRouter: лише з ним працює useBlocker (попередження перед виходом
 * з форми з незбереженими змінами). Маршрути й далі описано в router.tsx: їх рендерить один
 * маршрут «*»
 */
const router = createBrowserRouter([
  { path: '*', element: <AppRoutes />, ErrorBoundary: RethrowRouteError },
])

export const App = () => (
  <Providers>
    <RouterProvider router={router} />
  </Providers>
)

export default App
