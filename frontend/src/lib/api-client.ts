import axios from 'axios'
import { env } from '@/config/env'
import type { AxiosInstance, AxiosResponse, AxiosError } from 'axios'

export const apiClient: AxiosInstance = axios.create({
  baseURL: env.apiBaseUrl,
  withCredentials: true,
  // Масиви як ?tags=a&tags=b: так їх читає FastAPI. За замовчуванням Axios шле tags[]=a,
  // і бекенд мовчки ігнорує такий параметр (фільтри каталогу не спрацюють)
  paramsSerializer: { indexes: null },
  headers: {
    'Content-Type': 'application/json',
  },
})

// Обробка помилок відповіді від сервера
apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  (error: AxiosError) => {
    // 401 від /auth/me означає просто «не увійшов», його обробляє useAuth
    if (error.response?.status === 401 && error.config?.url !== '/auth/me') {
      const { pathname, search, hash } = window.location
      if (pathname !== '/login' && pathname !== '/register/complete') {
        // Сторінка, де скінчилась сесія: LoginPage передасть її бекенду, і після входу
        // користувач повернеться сюди
        const next = `${pathname}${search}${hash}`
        window.location.href =
          next === '/'
            ? '/login'
            : `/login?${new URLSearchParams({ next }).toString()}`
      }
    }
    return Promise.reject(error)
  },
)

export default apiClient
