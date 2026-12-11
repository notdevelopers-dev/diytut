import { apiClient } from '@/lib/api-client'
import type { Page } from '@/types/common'
import type { JoinRequest, JoinRequestStatus } from '@/types/organization'
import type {
  Attendance,
  CategoryItem,
  ExperienceLevel,
  MyProjectJoinRequest,
  CatalogProject,
  Project,
  ProjectCategory,
  ProjectDetail,
  ProjectJoinRequestPage,
  ProjectJoinRequestStatus,
  ProjectParticipantAttendance,
  TagSuggestion,
} from '@/types/project'

export interface FetchProjectsParams {
  /** Пошук за назвою й описом (бекенд, ilike) */
  search?: string
  city_id?: number | null
  /** Проєкти з будь-якою з цих сфер */
  categories?: ProjectCategory[]
  /** Проєкти з будь-яким із цих хештегів (без «#») */
  tags?: string[]
  /**
   * Проміжок часу (ISO 8601 з поясом): події, що відбуваються в ньому хоча б частково
   * (ends_at > date_from, starts_at <= date_to)
   */
  date_from?: string | null
  date_to?: string | null
  /** true — лише 18+, false — лише відкриті для неповнолітніх; null — усі */
  is_adult_only?: boolean | null
  /** Проєкти, на які може подати заявку волонтер цього рівня (вимога не вища) */
  experience_level?: ExperienceLevel | null
  limit?: number
  offset?: number
}

/** Каталог: опубліковані проєкти, що ще не завершилися, нові першими, і їх кількість. */
export const fetchProjects = async (
  params?: FetchProjectsParams,
): Promise<Page<CatalogProject>> => {
  const search = params?.search?.trim()
  const { data } = await apiClient.get<Page<CatalogProject>>('/projects', {
    params: {
      ...(search ? { search } : {}),
      ...(params?.city_id ? { city_id: params.city_id } : {}),
      // Масиви йдуть як ?tags=a&tags=b (paramsSerializer у lib/api-client)
      ...(params?.categories?.length ? { categories: params.categories } : {}),
      ...(params?.tags?.length ? { tags: params.tags } : {}),
      ...(params?.date_from ? { date_from: params.date_from } : {}),
      ...(params?.date_to ? { date_to: params.date_to } : {}),
      // false — теж фільтр («лише відкриті для неповнолітніх»), тож перевіряємо тип
      ...(typeof params?.is_adult_only === 'boolean'
        ? { is_adult_only: params.is_adult_only }
        : {}),
      ...(params?.experience_level
        ? { experience_level: params.experience_level }
        : {}),
      ...(params?.limit ? { limit: params.limit } : {}),
      ...(params?.offset ? { offset: params.offset } : {}),
    },
  })
  return data
}

/** Усі сфери для фільтра: GET /api/categories (список змінюється лише з деплоєм) */
export const fetchCategories = async (): Promise<CategoryItem[]> => {
  const { data } = await apiClient.get<CategoryItem[]>('/categories')
  return data
}

/**
 * Останні заявки користувача на ці проєкти одним запитом (до 100 id); проєктів без
 * заявок у відповіді немає
 */
export const fetchMyProjectRequestStatuses = async (
  projectIds: number[],
): Promise<ProjectJoinRequestStatus[]> => {
  const { data } = await apiClient.get<ProjectJoinRequestStatus[]>(
    '/projects/my-request-statuses',
    { params: { project_id: projectIds } },
  )
  return data
}

/** Заявка на проєкт; супровідний лист необов'язковий (до 1000 символів) */
export const createProjectJoinRequest = async (
  projectId: number,
  message: string,
): Promise<JoinRequest> => {
  const { data } = await apiClient.post<JoinRequest>(
    `/projects/${projectId}/join-requests`,
    { message: message.trim() || null },
  )
  return data
}

/** Скасувати свою заявку (в очікуванні чи схвалену) до початку події */
export const cancelProjectJoinRequest = async (
  projectId: number,
): Promise<JoinRequest> => {
  const { data } = await apiClient.delete<JoinRequest>(
    `/projects/${projectId}/my-request`,
  )
  return data
}

/** Скільки власних заявок на сторінці «Мої заявки» */
export const MY_REQUESTS_PAGE_SIZE = 10

/**
 * Сторінка власних заявок на проєкти, свіжіші першими. Беремо на одну більше, щоб
 * знати, чи є наступна сторінка: загальної кількості бекенд не віддає.
 */
export const fetchMyProjectRequests = async (
  offset: number,
): Promise<{ items: MyProjectJoinRequest[]; hasMore: boolean }> => {
  const { data } = await apiClient.get<MyProjectJoinRequest[]>(
    '/users/me/project-requests',
    { params: { limit: MY_REQUESTS_PAGE_SIZE + 1, offset } },
  )
  return {
    items: data.slice(0, MY_REQUESTS_PAGE_SIZE),
    hasMore: data.length > MY_REQUESTS_PAGE_SIZE,
  }
}

/** Проєкт разом із числом зайнятих місць; чернетку бачать лише учасники організації */
export const fetchProject = async (
  projectId: number,
): Promise<ProjectDetail> => {
  const { data } = await apiClient.get<ProjectDetail>(`/projects/${projectId}`)
  return data
}

/** Скільки заявок на проєкт за раз (ліміт бекенду — 100) */
export const PROJECT_REQUESTS_PAGE_SIZE = 20

/**
 * Сторінка заявок на проєкт для його організації (з правом review_requests), давніші
 * першими, з рівнем і годинами волонтера: заявки, total під статусом і пошуком і
 * лічильники статусів. Пошук (ім'я, нікнейм, текст заявки) — на бекенді.
 */
export const fetchProjectJoinRequests = async (
  projectId: number,
  status: JoinRequestStatus,
  offset: number,
  search = '',
): Promise<ProjectJoinRequestPage> => {
  const { data } = await apiClient.get<ProjectJoinRequestPage>(
    `/projects/${projectId}/join-requests/page`,
    {
      params: {
        status,
        ...(search ? { search } : {}),
        limit: PROJECT_REQUESTS_PAGE_SIZE,
        offset,
      },
    },
  )
  return data
}

/** Тіло POST /projects (app.schemas.projects.ProjectCreate) */
export interface ProjectPayload {
  /** Від імені якої з організацій користувача; без поля — організація за замовчуванням */
  organization_id?: number
  /** draft: лише назва обов'язкова; published: повна перевірка полів */
  status: 'draft' | 'published'
  title: string
  description?: string
  starts_at?: string
  ends_at?: string
  is_online: boolean
  city_id?: number
  address?: string
  capacity?: number
  volunteer_hours?: number
  is_adult_only: boolean
  experience_level: ExperienceLevel
  categories: ProjectCategory[]
  tags: string[]
}

/** Створити проєкт від імені однієї з організацій користувача */
export const createProject = async (
  payload: ProjectPayload,
): Promise<Project> => {
  const { data } = await apiClient.post<Project>('/projects', payload)
  return data
}

/**
 * Підказки хештегів за початком q (без «#»; порожній — найпопулярніші). Лише хештеги
 * проєктів каталогу, популярні першими
 */
export const fetchTagSuggestions = async (
  q: string,
  limit = 8,
): Promise<TagSuggestion[]> => {
  const { data } = await apiClient.get<TagSuggestion[]>('/projects/tags', {
    params: { ...(q ? { q } : {}), limit },
  })
  return data
}

/** Додати або замінити обкладинку проєкту: JPEG, PNG чи WebP до 10 МБ, від 800×400 px */
export const uploadProjectPhoto = async (
  projectId: number,
  file: File,
): Promise<ProjectDetail> => {
  const body = new FormData()
  body.append('file', file)
  // Явний multipart: інакше типовий для apiClient application/json змусив би axios
  // перетворити FormData на JSON. Межу (boundary) браузер допише сам
  const { data } = await apiClient.post<ProjectDetail>(
    `/projects/${projectId}/photo`,
    body,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  )
  return data
}

/**
 * Зміна проєкту (PATCH /projects/{id}): лише передані поля. null стирає поле, яке в
 * чернетці може бути порожнім (description, starts_at, ends_at, city_id, address,
 * capacity, volunteer_hours)
 */
export type ProjectPatch = {
  [K in keyof Omit<ProjectPayload, 'organization_id' | 'status'>]?:
    ProjectPayload[K] | null
}

export const updateProject = async (
  projectId: number,
  patch: ProjectPatch,
): Promise<ProjectDetail> => {
  const { data } = await apiClient.patch<ProjectDetail>(
    `/projects/${projectId}`,
    patch,
  )
  return data
}

/**
 * Скасувати опублікований проєкт, поки подія не завершилася (право cancel_projects).
 * Причину (до 2000 символів) бачать волонтери у сповіщенні й на сторінці проєкту
 */
export const cancelProject = async (
  projectId: number,
  reason: string,
): Promise<ProjectDetail> => {
  const { data } = await apiClient.post<ProjectDetail>(
    `/projects/${projectId}/cancel`,
    { reason },
  )
  return data
}

/**
 * Опублікувати чернетку: повна перевірка полів, як під час створення опублікованого
 * проєкту. Бракує полів — 422 з помилками полів, і чернетка лишається чернеткою
 */
export const publishProject = async (
  projectId: number,
): Promise<ProjectDetail> => {
  const { data } = await apiClient.post<ProjectDetail>(
    `/projects/${projectId}/publish`,
  )
  return data
}

/** Прибрати обкладинку; проєкт без фото — не помилка */
export const deleteProjectPhoto = async (
  projectId: number,
): Promise<ProjectDetail> => {
  const { data } = await apiClient.delete<ProjectDetail>(
    `/projects/${projectId}/photo`,
  )
  return data
}

/** Скільки учасників на сторінці підтвердження за раз */
export const ATTENDANCES_PAGE_SIZE = 100

/** Найбільший пакет підтвердження, який приймає бекенд (MAX_ATTENDANCE_BATCH) */
export const MAX_ATTENDANCE_BATCH = 100

/**
 * Схвалені учасники проєкту зі станом участі, давніші заявки спершу. Лише з правом
 * credit_hours; загальної кількості бекенд не віддає
 */
export const fetchProjectAttendances = async (
  projectId: number,
  offset: number,
): Promise<ProjectParticipantAttendance[]> => {
  const { data } = await apiClient.get<ProjectParticipantAttendance[]>(
    `/projects/${projectId}/attendances`,
    { params: { limit: ATTENDANCES_PAGE_SIZE, offset } },
  )
  return data
}

/** Години як їх приймає бекенд: рядок з крапкою, напр. "2.5"; "0" — не прийшов */
export interface AttendanceEntry {
  user_id: number
  hours: string
}

/**
 * Частину пакетів збережено, а наступний бекенд відхилив: `saved` уже підтверджено,
 * `failure` — помилка запиту, що не пройшов
 */
export class PartialAttendanceError extends Error {
  readonly saved: Attendance[]
  readonly failure: unknown

  constructor(saved: Attendance[], failure: unknown) {
    super('Attendance batch partially saved')
    this.saved = saved
    this.failure = failure
  }
}

/**
 * Підтвердити участь після завершення події. Бекенд приймає пакет з 1–100 волонтерів і
 * зберігає його повністю або ніяк (уже підтверджений хоч один — 409
 * attendance_already_confirmed), тож більший список надсилається частинами по 100. Якщо
 * впала не перша частина — PartialAttendanceError зі збереженими записами
 */
export const confirmAttendances = async (
  projectId: number,
  entries: AttendanceEntry[],
): Promise<Attendance[]> => {
  const saved: Attendance[] = []
  for (let start = 0; start < entries.length; start += MAX_ATTENDANCE_BATCH) {
    try {
      const { data } = await apiClient.post<Attendance[]>(
        `/projects/${projectId}/attendances`,
        { entries: entries.slice(start, start + MAX_ATTENDANCE_BATCH) },
      )
      saved.push(...data)
    } catch (error) {
      if (saved.length === 0) throw error
      throw new PartialAttendanceError(saved, error)
    }
  }
  return saved
}

/** Виправити години вже підтвердженої участі (зокрема 0 → прийшов) */
export const updateAttendance = async (
  projectId: number,
  userId: number,
  hours: string,
): Promise<Attendance> => {
  const { data } = await apiClient.patch<Attendance>(
    `/projects/${projectId}/attendances/${userId}`,
    { hours },
  )
  return data
}

/** Відгук організації про волонтера (target = "volunteer"); коментар необов'язковий */
export interface VolunteerFeedbackInput {
  attendanceId: number
  rating: number
  comment: string
}

/**
 * Залишити відгук про волонтера після нарахування годин (R-28): лише за `hours > 0` і з
 * правом `leave_reviews`. Повторний — 409 feedback_already_exists
 */
export const createVolunteerFeedback = async ({
  attendanceId,
  rating,
  comment,
}: VolunteerFeedbackInput): Promise<void> => {
  await apiClient.post(`/attendances/${attendanceId}/feedback`, {
    target: 'volunteer',
    rating,
    comment: comment.trim() || null,
  })
}
