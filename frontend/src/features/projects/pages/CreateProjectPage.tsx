import { useEffect, useId, useState } from 'react'
import type { ChangeEvent, FormEvent, KeyboardEvent, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, X } from 'lucide-react'
import { useToast } from '@/components/feedback/useToast'
import { ConfirmDialog, UnsavedChangesDialog } from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import { useCities } from '@/features/cities/hooks'
import { canManageProjects } from '@/features/organizations/utils'
import { useActiveOrganization } from '@/features/users/profileMode'
import { useDebounce } from '@/hooks/useDebounce'
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard'
import {
  apiErrorField,
  apiErrorText,
  formatApiErrors,
  getApiErrorMessage,
  getApiErrors,
} from '@/lib/errors'
import type { ApiErrorItem, ApiErrorMessages } from '@/lib/errors'
import { isoToKyivInput, kyivToIso } from '@/lib/kyiv-time'
import type {
  ExperienceLevel,
  Project,
  ProjectCategory,
  ProjectDetail,
} from '@/types/project'
import {
  createProject,
  deleteProjectPhoto,
  publishProject,
  updateProject,
  uploadProjectPhoto,
} from '../api'
import type { ProjectPatch, ProjectPayload } from '../api'
import { CancelProjectDialog } from '../components/CancelProjectDialog'
import { CoverCropDialog } from '../components/CoverCropDialog'
import type { CropState } from '../components/CoverCropDialog'
import { cropCover } from '../cover'
import type { CropArea } from '../cover'
import { useCancelProject, useCategories, useTagSuggestions } from '../hooks'

type SaveMode = 'draft' | 'published'

const TITLE_MIN = 5
const TITLE_MAX = 100
// Як MAX_ADDRESS_LENGTH на бекенді
const ADDRESS_MAX = 500
const DESCRIPTION_MIN = 20
const DESCRIPTION_MAX = 2000
const MAX_CATEGORIES = 2
const MAX_TAGS = 5
const MAX_TAG_LENGTH = 30
const MAX_CAPACITY = 100000
const MAX_HOURS = 999.99

// Слова з літер і цифр, розділені одним «_», «-» або апострофом (як на бекенді)
const TAG_PATTERN = /^[\p{L}\p{N}]+(?:[_\-ʼ'’][\p{L}\p{N}]+)*$/u
// Роздільник у кінці ще не введеного тегу («толока-»): для підказок його відкидаємо
const TRAILING_TAG_SEPARATORS = /[_\-ʼ'’]+$/u
const MAX_TAG_SUGGESTIONS = 8

// Обмеження фото — як у app/storage.py: перевіряємо до відправлення, щоб не чекати
// відмови сервера, а він однаково перевіряє все сам
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PHOTO_MAX_MB = 10
const PHOTO_MAX_BYTES = PHOTO_MAX_MB * 1024 * 1024
const PHOTO_MAX_PIXELS = 60_000_000
const PHOTO_MIN_WIDTH = 800
const PHOTO_MIN_HEIGHT = 400
const PHOTO_HINT = `JPEG, PNG або WebP до ${PHOTO_MAX_MB} МБ, щонайменше ${PHOTO_MIN_WIDTH}×${PHOTO_MIN_HEIGHT} px`

const EXPERIENCE_OPTIONS: { value: ExperienceLevel; label: string }[] = [
  { value: 'novice', label: 'Без досвіду (новачок)' },
  { value: 'interested', label: 'Зацікавлений' },
  { value: 'amateur', label: 'Базовий досвід (аматор)' },
  { value: 'experienced', label: 'Досвідчений' },
  { value: 'pro', label: 'Потрібен спеціальний досвід (профі)' },
]

interface FormValues {
  title: string
  description: string
  startsAt: string
  endsAt: string
  isOnline: boolean
  cityId: number | ''
  address: string
  capacity: string
  volunteerHours: string
  isAdultOnly: boolean
  experienceLevel: ExperienceLevel
  categories: ProjectCategory[]
  tags: string[]
}

type ErrorKey =
  | 'title'
  | 'description'
  | 'startsAt'
  | 'endsAt'
  | 'cityId'
  | 'address'
  | 'capacity'
  | 'volunteerHours'
  | 'categories'
  | 'tags'

type FormErrors = Partial<Record<ErrorKey, string>>

const INITIAL_VALUES: FormValues = {
  title: '',
  description: '',
  startsAt: '',
  endsAt: '',
  isOnline: false,
  cityId: '',
  address: '',
  capacity: '',
  volunteerHours: '',
  isAdultOnly: false,
  experienceLevel: 'novice',
  categories: [],
  tags: [],
}

const normalizeTag = (raw: string) =>
  raw.trim().replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '_')

const parseHours = (value: string) => Number(value.replace(',', '.'))

/**
 * Значення datetime-local («2026-12-05T10:00») — це київський час, хоч би де був браузер:
 * у ньому події показуються на сайті й рахує бекенд (NF-08). → ISO 8601 в UTC або null
 */
const kyivInputToIso = (value: string) => {
  const [date, time] = value.split('T')
  return date && time ? kyivToIso(date, time) : null
}

/** Обране фото до обрізання: з нього можна знову обрати кадр */
interface PhotoSource {
  file: File
  /** blob:-адреса оригіналу; звільняється, коли фото замінюють чи прибирають */
  url: string
  width: number
  height: number
}

interface PhotoDraft {
  /** Обрізаний кадр 2:1, який і завантажиться */
  file: File
  /** blob:-адреса обрізаного кадру для попереднього перегляду */
  previewUrl: string
  source: PhotoSource
  crop: CropState
}

/** Розміри зображення так, як його покаже браузер (з урахуванням повороту з EXIF) */
const readImageSize = (url: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image()
    image.onload = () =>
      resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => reject(new Error('decode failed'))
    image.src = url
  })

/** Перевірка фото до відправлення: текст помилки або розміри, якщо фото підходить */
const checkPhoto = async (
  file: File,
  url: string,
): Promise<{ problem: string } | { width: number; height: number }> => {
  if (!PHOTO_TYPES.includes(file.type)) {
    return { problem: 'Підтримуються лише зображення JPEG, PNG і WebP' }
  }
  if (file.size > PHOTO_MAX_BYTES) {
    return { problem: `Файл має бути не більшим за ${PHOTO_MAX_MB} МБ` }
  }
  try {
    const { width, height } = await readImageSize(url)
    if (width * height > PHOTO_MAX_PIXELS) {
      return { problem: 'Зображення має бути не більшим за 60 Мп' }
    }
    if (width < PHOTO_MIN_WIDTH || height < PHOTO_MIN_HEIGHT) {
      return {
        problem: `Зображення має бути щонайменше ${PHOTO_MIN_WIDTH}×${PHOTO_MIN_HEIGHT} px (це — ${width}×${height})`,
      }
    }
    return { width, height }
  } catch {
    return { problem: 'Не вдалося прочитати зображення. Оберіть інший файл' }
  }
}

/**
 * Для чернетки обов'язкова лише назва, а заповнені поля мають бути коректними.
 * Для публікації обов'язкові всі поля, які вимагає бекенд. minCapacity — скільки місць
 * уже зайнято прийнятими волонтерами: менше бекенд не дозволить (capacity_below_accepted).
 */
const validate = (
  values: FormValues,
  mode: SaveMode,
  minCapacity = 0,
): FormErrors => {
  const errors: FormErrors = {}
  const isPublish = mode === 'published'

  const title = values.title.trim()
  if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
    errors.title = `Назва: від ${TITLE_MIN} до ${TITLE_MAX} символів`
  }

  const description = values.description.trim()
  if (
    (isPublish || description) &&
    (description.length < DESCRIPTION_MIN ||
      description.length > DESCRIPTION_MAX)
  ) {
    errors.description = `Опис: від ${DESCRIPTION_MIN} до ${DESCRIPTION_MAX} символів`
  }

  const startsAt = values.startsAt ? kyivInputToIso(values.startsAt) : null
  const endsAt = values.endsAt ? kyivInputToIso(values.endsAt) : null
  if (isPublish && !values.startsAt) {
    errors.startsAt = 'Вкажіть дату й час початку'
  } else if (values.startsAt && !startsAt) {
    errors.startsAt = 'Некоректна дата чи час'
  } else if (isPublish && startsAt && Date.parse(startsAt) <= Date.now()) {
    // Чернетку з минулою датою зберегти можна, а опублікувати — ні (як на бекенді)
    errors.startsAt = 'Початок не може бути в минулому'
  }
  if (isPublish && !values.endsAt) {
    errors.endsAt = 'Вкажіть дату й час завершення'
  } else if (values.endsAt && !endsAt) {
    errors.endsAt = 'Некоректна дата чи час'
  } else if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    errors.endsAt = 'Завершення має бути пізніше за початок'
  }

  if (isPublish || values.capacity) {
    const capacity = Number(values.capacity)
    if (
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > MAX_CAPACITY
    ) {
      errors.capacity = `Кількість місць: ціле число від 1 до ${MAX_CAPACITY}`
    } else if (capacity < minCapacity) {
      errors.capacity = `Місць не може бути менше, ніж уже прийнято волонтерів (${minCapacity})`
    }
  }

  if (isPublish || values.volunteerHours) {
    const hours = parseHours(values.volunteerHours)
    if (!Number.isFinite(hours) || hours <= 0 || hours > MAX_HOURS) {
      errors.volunteerHours = `Години волонтерства: число від 0,01 до ${MAX_HOURS}`
    }
  }

  if (isPublish && !values.isOnline) {
    if (values.cityId === '') errors.cityId = 'Оберіть місто'
    if (!values.address.trim()) errors.address = 'Вкажіть адресу'
  }

  if (isPublish && values.categories.length < 1) {
    errors.categories = 'Оберіть хоча б одну категорію'
  }

  return errors
}

const buildPayload = (values: FormValues, mode: SaveMode): ProjectPayload => {
  const description = values.description.trim()
  const address = values.address.trim()
  const startsAt = kyivInputToIso(values.startsAt)
  const endsAt = kyivInputToIso(values.endsAt)
  return {
    status: mode,
    title: values.title.trim(),
    ...(description ? { description } : {}),
    ...(startsAt ? { starts_at: startsAt } : {}),
    ...(endsAt ? { ends_at: endsAt } : {}),
    is_online: values.isOnline,
    ...(!values.isOnline && values.cityId !== ''
      ? { city_id: values.cityId }
      : {}),
    ...(!values.isOnline && address ? { address } : {}),
    ...(values.capacity ? { capacity: Number(values.capacity) } : {}),
    ...(values.volunteerHours
      ? { volunteer_hours: parseHours(values.volunteerHours) }
      : {}),
    is_adult_only: values.isAdultOnly,
    experience_level: values.experienceLevel,
    categories: values.categories,
    tags: values.tags,
  }
}

/** Поля форми зі збереженої чернетки; час — київський, як його вводять у формі */
const valuesFromProject = (project: ProjectDetail): FormValues => ({
  title: project.title,
  description: project.description ?? '',
  startsAt: (project.starts_at && isoToKyivInput(project.starts_at)) ?? '',
  endsAt: (project.ends_at && isoToKyivInput(project.ends_at)) ?? '',
  isOnline: project.is_online,
  cityId: project.city_id ?? '',
  address: project.address ?? '',
  capacity: project.capacity === null ? '' : String(project.capacity),
  volunteerHours:
    project.volunteer_hours === null
      ? ''
      : String(Number(project.volunteer_hours)).replace('.', ','),
  isAdultOnly: project.is_adult_only,
  experienceLevel: project.experience_level,
  categories: project.categories,
  tags: project.tags,
})

/**
 * Усі поля форми у форматі PATCH: порожнє поле стає null і стирає збережене значення, а
 * місто й адреса онлайн-події стираються, як і при створенні їх не надсилають
 */
const toPatch = (values: FormValues): Required<ProjectPatch> => {
  const payload = buildPayload(values, 'draft')
  return {
    title: payload.title,
    description: payload.description ?? null,
    starts_at: payload.starts_at ?? null,
    ends_at: payload.ends_at ?? null,
    is_online: payload.is_online,
    city_id: payload.city_id ?? null,
    address: payload.address ?? null,
    capacity: payload.capacity ?? null,
    volunteer_hours: payload.volunteer_hours ?? null,
    is_adult_only: payload.is_adult_only,
    experience_level: payload.experience_level,
    categories: payload.categories,
    tags: payload.tags,
  }
}

/**
 * Зміни чернетки (PATCH) — лише поля, які відрізняються від збережених: двоє учасників,
 * що водночас редагують різні поля однієї чернетки, не перезаписують правок одне одного
 */
const buildPatch = (values: FormValues, saved: FormValues): ProjectPatch => {
  const next = toPatch(values)
  const previous = toPatch(saved)
  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) =>
        JSON.stringify(value) !==
        JSON.stringify(previous[key as keyof ProjectPatch]),
    ),
  )
}

// Назви полів бекенду (ProjectCreate) -> ключі помилок форми
const API_FIELD_TO_KEY: Partial<Record<string, ErrorKey>> = {
  title: 'title',
  description: 'description',
  starts_at: 'startsAt',
  ends_at: 'endsAt',
  city_id: 'cityId',
  address: 'address',
  capacity: 'capacity',
  volunteer_hours: 'volunteerHours',
  categories: 'categories',
  tags: 'tags',
}

/** Тексти над формою, точніші за загальні тексти кодів */
const SUBMIT_MESSAGES: ApiErrorMessages = {
  not_authenticated: 'Увійдіть, щоб створити проєкт',
  organization_not_approved:
    'Організацію ще не підтверджено. Ви можете зберегти чернетку, а опублікувати проєкт — після підтвердження',
  organization_blocked: 'Організацію заблоковано: створювати проєкти не можна',
}

/** Ключ поля форми для помилки або undefined, якщо помилка стосується запиту загалом */
const errorKey = (item: ApiErrorItem): ErrorKey | undefined => {
  // Помилка двох полів (loc ["body"]): показуємо під тим, яке зазвичай виправляють
  if (item.type === 'ends_before_start') return 'endsAt'
  const field = apiErrorField(item)
  return field !== undefined && Object.hasOwn(API_FIELD_TO_KEY, field)
    ? API_FIELD_TO_KEY[field]
    : undefined
}

/**
 * Розкладає помилки відповіді по полях форми за кодами; решта (403, 409, поля, яких на формі
 * немає) — загальне повідомлення над кнопками, або undefined, якщо такої немає.
 */
const parseApiErrors = (error: unknown) => {
  const fields: FormErrors = {}
  const unplaced: ApiErrorItem[] = []
  for (const item of getApiErrors(error)) {
    if (item.type === 'location_required') {
      fields.cityId ??= 'Для офлайн-проєкту вкажіть місто'
      fields.address ??= 'Для офлайн-проєкту вкажіть адресу'
      continue
    }
    const key = errorKey(item)
    // Поле відоме, а тексту для коду немає (перевірка, якої форма сама не робить):
    // загальний текст під полем, а не англійський msg бекенду чи нічого
    if (key !== undefined)
      fields[key] ??= apiErrorText(item) ?? 'Перевірте це поле'
    else unplaced.push(item)
  }
  return {
    fields,
    general: formatApiErrors(unplaced, { messages: SUBMIT_MESSAGES }),
  }
}

const inputClass = (hasError: boolean) =>
  `w-full rounded-lg border bg-main-light px-3 py-2 text-sm text-black placeholder:text-muted focus:ring-2 focus:ring-main focus:outline-none ${
    hasError ? 'border-danger' : 'border-main'
  }`

interface FieldProps {
  label: string
  isRequired?: boolean
  error?: string
  hint?: string
  children: ReactNode
}

const Field = ({ label, isRequired, error, hint, children }: FieldProps) => (
  <label className="flex flex-col gap-1">
    <span className="text-sm font-medium">
      {label}
      {isRequired && <span className="text-danger"> *</span>}
    </span>
    {children}
    {hint && !error && <span className="text-xs text-muted">{hint}</span>}
    {error && (
      <span role="alert" className="text-xs font-medium text-danger">
        {error}
      </span>
    )}
  </label>
)

interface SaveVariables {
  mode: SaveMode
  values: FormValues
  /** Нове фото; null — фото не змінюється (або прибирається, якщо removeCover) */
  photo: File | null
  removeCover: boolean
}

interface SaveResult {
  project: Project
  /** Проєкт збережено, але фото не прийнято чи не прибрано: текст причини */
  photoError: string | null
  /** Чернетку збережено, але опублікувати не вдалося: помилка запиту публікації */
  publishError: unknown
}

interface ProjectFormPageProps {
  /**
   * Збережений проєкт для редагування: чернетка або опублікований, що ще не почався; без
   * нього — створення нового проєкту
   */
  editing?: ProjectDetail
}

/**
 * Форма проєкту: створення (SCRUM-132, SCRUM-159), редагування чернетки з її публікацією
 * (SCRUM-160) і редагування опублікованого проєкту з його скасуванням (SCRUM-161).
 * Створення — від імені активної організації, редагування — від імені організації проєкту.
 */
const ProjectFormPage = ({ editing }: ProjectFormPageProps) => {
  const isEdit = editing !== undefined
  // Опублікований проєкт лише змінюють чи скасовують: у чернетки він не повертається
  const isPublishedEdit = editing?.status === 'published'
  // Прийнятих волонтерів більше, ніж місць, бути не може
  const minCapacity = editing?.accepted_count ?? 0
  // Момент відкриття форми: з ним порівнюється початок події
  const [openedAt] = useState(() => Date.now())
  // Подія, що вже йде: змінювати її не можна (project_already_started), а скасувати — так,
  // поки вона не завершилася
  const isStarted =
    isPublishedEdit &&
    Boolean(editing?.starts_at) &&
    Date.parse(editing?.starts_at ?? '') <= openedAt
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const { isLoading: isAuthLoading } = useAuth()
  // Організація, обрана в меню (SCRUM-158); без вибору — за замовчуванням. Чернетку
  // змінюють від імені її організації, хоч би яка була активною
  const {
    organization: activeOrganization,
    organizations,
    isLoading: isOrgsLoading,
  } = useActiveOrganization()
  const organization = isEdit
    ? (organizations.find((org) => org.id === editing.organization_id) ?? null)
    : activeOrganization
  const { cities, error: citiesError } = useCities()
  const { data: categoryItems = [], isError: isCategoriesError } =
    useCategories()

  // Збережені значення: з ними порівнюється форма, щоб знати, чи є незбережені зміни
  const [baseline, setBaseline] = useState<FormValues>(() =>
    editing ? valuesFromProject(editing) : INITIAL_VALUES,
  )
  const [values, setValues] = useState<FormValues>(baseline)
  const [errors, setErrors] = useState<FormErrors>({})
  const [attemptedMode, setAttemptedMode] = useState<SaveMode | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isConfirmingPublish, setIsConfirmingPublish] = useState(false)
  const [isConfirmingSchedule, setIsConfirmingSchedule] = useState(false)
  const [isCancelOpen, setIsCancelOpen] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [tagInput, setTagInput] = useState('')
  const [tagError, setTagError] = useState<string | null>(null)
  const [isTagFocused, setIsTagFocused] = useState(false)
  // Виділена підказка прив'язана до списку, у якому її обрано: коли дебаунсований запит
  // повертає інший список, виділення скидається, а не перескакує на інший тег
  const [activeState, setActiveState] = useState({ key: '', index: -1 })
  const [photo, setPhoto] = useState<PhotoDraft | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [isCheckingPhoto, setIsCheckingPhoto] = useState(false)
  // Фото, для якого зараз обирають кадр: нове або вже обране («Змінити кадр»)
  const [cropTarget, setCropTarget] = useState<{
    source: PhotoSource
    initial: CropState | null
  } | null>(null)
  const [isCropping, setIsCropping] = useState(false)
  // Збережена обкладинка чернетки і чи прибрати її під час збереження
  const [coverUrl, setCoverUrl] = useState(editing?.cover_url ?? null)
  const [removeCover, setRemoveCover] = useState(false)
  const suggestionsId = useId()
  const tagInputId = useId()
  const photoInputId = useId()
  const publishHintId = useId()

  const canCreate = canManageProjects(organization)
  // Скасувати опублікований проєкт — окреме право (бекенд: cancel_projects)
  const canCancel = Boolean(
    organization?.permissions?.includes('cancel_projects'),
  )
  // Публікувати можуть лише підтверджені організації, а чернетки — будь-які
  const canPublish = organization?.status === 'approved'
  // Відхилена організація підтвердження сама не дочекається: її треба подати знову
  const isOrgRejected = organization?.status === 'rejected'
  // Подати заявку знову може лише власник, на сторінці редагування організації. Параметр
  // organization_id робить її активною: чернетка може належати не активній організації
  const resubmitPath =
    isOrgRejected && organization?.role === 'owner'
      ? `/organization/edit?organization_id=${organization.id}`
      : null
  // Фото бекенд приймає теж лише від підтверджених організацій
  const canUploadPhoto = canPublish

  // Підказки хештегів: за початком тегу, що вводиться, а з порожнім полем — популярні
  const tagPrefix = normalizeTag(tagInput).replace(TRAILING_TAG_SEPARATORS, '')
  const suggestionPrefix = useDebounce(tagPrefix, 250)
  const canSuggest =
    isTagFocused &&
    values.tags.length < MAX_TAGS &&
    (suggestionPrefix === '' ||
      (suggestionPrefix.length <= MAX_TAG_LENGTH &&
        TAG_PATTERN.test(suggestionPrefix)))
  const { data: suggestionItems = [] } = useTagSuggestions(
    suggestionPrefix,
    canSuggest,
  )
  const suggestions = canSuggest
    ? suggestionItems
        .filter((item) => !values.tags.includes(item.tag))
        .slice(0, MAX_TAG_SUGGESTIONS)
    : []
  const isSuggestionsOpen = suggestions.length > 0
  const suggestionsKey = suggestions.map((item) => item.tag).join(' ')
  const activeSuggestion =
    activeState.key === suggestionsKey ? activeState.index : -1
  const setActiveSuggestion = (next: number | ((index: number) => number)) =>
    setActiveState({
      key: suggestionsKey,
      index: typeof next === 'function' ? next(activeSuggestion) : next,
    })

  // blob:-адреса попереднього перегляду живе, поки фото обране
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.previewUrl)
    },
    [photo],
  )
  // Оригінал живе довше за кадр: «Змінити кадр» дає новий кадр з того самого оригіналу
  const photoSource = photo?.source
  useEffect(
    () => () => {
      if (photoSource) URL.revokeObjectURL(photoSource.url)
    },
    [photoSource],
  )

  const isDirty =
    tagInput.trim() !== '' ||
    photo !== null ||
    removeCover ||
    JSON.stringify(values) !== JSON.stringify(baseline)
  // Перехід з форми з незбереженими змінами — після питання; форми без прав чи під час
  // завантаження немає, і питати нема про що
  const { blocker, leave } = useUnsavedChangesGuard(
    isDirty && canCreate && !isAuthLoading && !isOrgsLoading,
  )

  /** Ключі помилок під полями й текст над кнопками для помилки збереження чи публікації */
  const showSaveError = (error: unknown, prefix = '') => {
    const { fields, general } = parseApiErrors(error)
    setErrors(fields)
    setSubmitError(
      prefix +
        (general ??
          (Object.keys(fields).length > 0
            ? 'Виправте виділені поля'
            : getApiErrorMessage(
                error,
                'Не вдалося зберегти проєкт. Спробуйте ще раз',
                { messages: SUBMIT_MESSAGES },
              ))),
    )
  }

  /**
   * Створення чи зміна чернетки, потім фото (йому потрібен id проєкту), потім публікація
   * чернетки. Збережене вже не відкочується: якщо фото не прийнято чи публікація не
   * вдалася, про це повідомляємо, а повторне збереження не створить дубліката
   */
  const save = async ({
    mode,
    values: saved,
    photo: newPhoto,
    removeCover: shouldRemoveCover,
  }: SaveVariables): Promise<SaveResult> => {
    let project: Project = editing
      ? await updateProject(editing.id, buildPatch(saved, baseline))
      : await createProject({
          ...buildPayload(saved, mode),
          ...(organization ? { organization_id: organization.id } : {}),
        })
    let photoError: string | null = null
    try {
      if (newPhoto) project = await uploadProjectPhoto(project.id, newPhoto)
      else if (shouldRemoveCover) project = await deleteProjectPhoto(project.id)
    } catch (error) {
      photoError = getApiErrorMessage(
        error,
        newPhoto ? 'Не вдалося завантажити фото' : 'Не вдалося прибрати фото',
      )
    }
    let publishError: unknown = null
    if (editing?.status === 'draft' && mode === 'published') {
      try {
        project = await publishProject(project.id)
      } catch (error) {
        publishError = error
      }
    }
    return { project, photoError, publishError }
  }

  const mutation = useMutation({
    mutationFn: save,
    onSuccess: (
      { project, photoError: uploadError, publishError },
      { values: saved },
    ) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      void queryClient.invalidateQueries({ queryKey: ['organizations'] })
      // Лічильники на головній (активні проєкти)
      void queryClient.invalidateQueries({ queryKey: ['home'] })
      if (uploadError) {
        showToast(
          `Проєкт збережено, але фото не змінено: ${uploadError}`,
          'error',
        )
      }

      if (!isEdit && project.status === 'draft') {
        // Далі чернетка редагується за власною адресою: повторне збереження її змінить,
        // а не створить ще одну
        showToast('Чернетку збережено')
        leave()
        void navigate(`/organization/projects/${project.id}/edit`, {
          replace: true,
        })
        return
      }

      if (isEdit) {
        // Зміни чернетки збережено, навіть якщо публікація не вдалася
        setBaseline(saved)
        setCoverUrl(project.cover_url)
        setPhoto(null)
        setRemoveCover(false)
      }

      if (publishError) {
        showSaveError(publishError, 'Зміни збережено, але не опубліковано. ')
        return
      }

      if (isPublishedEdit) {
        showToast('Зміни збережено')
        leave()
        void navigate(`/projects/${project.id}`)
        return
      }

      if (project.status === 'draft') {
        setErrors({})
        setAttemptedMode(null)
        setSubmitError(null)
        showToast('Чернетку збережено')
        return
      }

      showToast('Проєкт опубліковано')
      leave()
      void navigate(
        isEdit
          ? `/projects/${project.id}`
          : `/organizations/${project.organization_id}`,
      )
    },
    onError: (error: unknown) => showSaveError(error),
  })

  const cancelMutation = useCancelProject(editing?.id ?? 0)

  const isSubmitting = mutation.isPending
  const submittingMode = mutation.variables?.mode

  // Обкладинка у формі: нове фото, інакше збережене, якщо його не прибрано
  const shownCover = photo?.previewUrl ?? (removeCover ? null : coverUrl)

  // Зміни опублікованого проєкту, про які бекенд сповіщає волонтерів (NOTIFIED_CHANGES):
  // дата чи час — учасників і заявників на розгляді; місце й години — лише учасників
  const isDateChanged =
    isPublishedEdit &&
    (values.startsAt !== baseline.startsAt || values.endsAt !== baseline.endsAt)
  // Місто й адреса онлайн-події для волонтерів не місце, поки вона лишається онлайн
  const isPlaceChanged =
    isPublishedEdit &&
    (values.isOnline !== baseline.isOnline ||
      (!values.isOnline &&
        (values.cityId !== baseline.cityId ||
          values.address.trim() !== baseline.address.trim())))
  const isHoursChanged =
    isPublishedEdit &&
    // Object.is: два порожні поля (NaN) — не зміна
    !Object.is(
      parseHours(values.volunteerHours),
      parseHours(baseline.volunteerHours),
    )
  const notifiedChanges = [
    isDateChanged && 'дату або час',
    isPlaceChanged && 'місце',
    isHoursChanged && 'кількість волонтерських годин',
  ].filter(Boolean)
  const notifiedText =
    notifiedChanges.length === 0
      ? null
      : `Ви змінюєте ${notifiedChanges.join(', ')}: ${
          !isDateChanged
            ? 'учасники проєкту отримають сповіщення.'
            : isPlaceChanged || isHoursChanged
              ? 'учасники проєкту отримають сповіщення, а заявники, чиї заявки ще на розгляді, — лише про дату й час.'
              : 'учасники проєкту й заявники, чиї заявки ще на розгляді, отримають сповіщення.'
        }`

  // Після першої спроби збереження помилки оновлюються під час введення
  const update = (patch: Partial<FormValues>) => {
    const next = { ...values, ...patch }
    setValues(next)
    if (attemptedMode) setErrors(validate(next, attemptedMode, minCapacity))
  }

  /** Перевірка полів для режиму; true, якщо можна надсилати */
  const check = (mode: SaveMode) => {
    setAttemptedMode(mode)
    const found = validate(values, mode, minCapacity)
    setErrors(found)
    return Object.keys(found).length === 0
  }

  const submit = (mode: SaveMode) => {
    setIsConfirmingPublish(false)
    setIsConfirmingSchedule(false)
    if (!check(mode)) return
    setSubmitError(null)
    mutation.mutate({
      mode,
      values,
      photo: canUploadPhoto && photo ? photo.file : null,
      removeCover,
    })
  }

  /** Зміни опублікованого проєкту; про нові дату, час чи місце — після підтвердження */
  const submitPublishedEdit = () => {
    if (!check('published')) return
    if (!isDirty) {
      showToast('Змін немає')
      return
    }
    if (notifiedText) setIsConfirmingSchedule(true)
    else submit('published')
  }

  // Публікація — після підтвердження: проєкт одразу побачать волонтери
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isStarted) return
    if (isPublishedEdit) {
      submitPublishedEdit()
      return
    }
    if (!canPublish) return
    if (check('published')) setIsConfirmingPublish(true)
  }

  const cancelProject = (reason: string) => {
    if (!editing) return
    setCancelError(null)
    cancelMutation.mutate(reason, {
      onSuccess: () => {
        showToast('Проєкт скасовано')
        leave()
        void navigate(`/projects/${editing.id}`)
      },
      onError: (error: unknown) =>
        setCancelError(
          getApiErrorMessage(
            error,
            'Не вдалося скасувати проєкт. Спробуйте ще раз',
          ),
        ),
    })
  }

  // Скасувати можна опублікований проєкт, поки подія не завершилася, і лише з правом
  // cancel_projects
  const cancelButton =
    isPublishedEdit && canCancel ? (
      <button
        type="button"
        data-testid="cancel-project-button"
        disabled={isSubmitting}
        onClick={() => {
          setCancelError(null)
          setIsCancelOpen(true)
        }}
        className="rounded-xl border border-danger bg-white px-6 py-3 text-sm font-medium text-danger shadow-md transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        Скасувати проєкт
      </button>
    ) : null

  // Про незбережені зміни питає UnsavedChangesDialog
  const handleClose = () => {
    // Форму відкрито за прямим посиланням: «назад» вивело б із сайту
    const historyIndex = (window.history.state as { idx?: number } | null)?.idx
    if (historyIndex) void navigate(-1)
    else void navigate('/organization/dashboard')
  }

  const toggleCategory = (key: ProjectCategory) => {
    if (values.categories.includes(key)) {
      update({ categories: values.categories.filter((item) => item !== key) })
    } else if (values.categories.length < MAX_CATEGORIES) {
      update({ categories: [...values.categories, key] })
    }
  }

  const handlePhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    // Те саме фото можна обрати знову після прибирання
    input.value = ''
    if (!file) return
    const url = URL.createObjectURL(file)
    setIsCheckingPhoto(true)
    const result = await checkPhoto(file, url)
    setIsCheckingPhoto(false)
    if ('problem' in result) {
      URL.revokeObjectURL(url)
      setPhotoError(result.problem)
      return
    }
    setPhotoError(null)
    // Обкладинка завжди 2:1: спершу кадр, і лише він потрапить у форму
    setCropTarget({ source: { file, url, ...result }, initial: null })
  }

  const closeCrop = () => {
    // Нове фото без обраного кадру не потрібне: оригінал обраного фото ще знадобиться
    if (cropTarget && cropTarget.source !== photo?.source) {
      URL.revokeObjectURL(cropTarget.source.url)
    }
    setCropTarget(null)
  }

  const confirmCrop = async (area: CropArea, crop: CropState) => {
    if (!cropTarget) return
    const { source } = cropTarget
    setIsCropping(true)
    try {
      const file = await cropCover(source.url, area, source.file.name)
      setPhoto({ file, previewUrl: URL.createObjectURL(file), source, crop })
      setRemoveCover(false)
      setPhotoError(null)
      setCropTarget(null)
    } catch {
      setPhotoError('Не вдалося обрізати фото. Спробуйте інше')
      closeCrop()
    } finally {
      setIsCropping(false)
    }
  }

  // Нове фото просто відкидаємо, а збережене прибирається під час збереження
  const removePhoto = () => {
    if (photo) setPhoto(null)
    else setRemoveCover(true)
    setPhotoError(null)
  }

  const addTag = (raw = tagInput) => {
    const tag = normalizeTag(raw)
    if (!tag) return
    if (tag.length > MAX_TAG_LENGTH || !TAG_PATTERN.test(tag)) {
      setTagError(
        `Тег: до ${MAX_TAG_LENGTH} символів, лише літери, цифри, «_» і «-»`,
      )
      return
    }
    if (values.tags.includes(tag)) {
      setTagInput('')
      return
    }
    if (values.tags.length >= MAX_TAGS) {
      setTagError(`Не більше ${MAX_TAGS} тегів`)
      return
    }
    update({ tags: [...values.tags, tag] })
    setTagInput('')
    setTagError(null)
    setActiveSuggestion(-1)
  }

  const handleTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isSuggestionsOpen && event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveSuggestion((index) => (index + 1) % suggestions.length)
    } else if (isSuggestionsOpen && event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveSuggestion((index) =>
        index <= 0 ? suggestions.length - 1 : index - 1,
      )
    } else if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      const chosen = isSuggestionsOpen
        ? suggestions[activeSuggestion]
        : undefined
      addTag(chosen ? chosen.tag : tagInput)
    } else if (event.key === 'Escape' && isSuggestionsOpen) {
      event.preventDefault()
      setIsTagFocused(false)
    }
  }

  // Поки список організацій вантажиться, активною могла б здатися інша
  if (isAuthLoading || isOrgsLoading) {
    return (
      <div className="mx-auto w-full max-w-5xl p-4 text-sm text-muted">
        Завантаження...
      </div>
    )
  }

  // Форма лише для учасника з правом manage_projects
  if (!canCreate) {
    const action = isEdit ? 'змінювати' : 'створювати'
    const reason = !organization
      ? 'У вас ще немає організації. Створіть її, щоб публікувати проєкти.'
      : organization.status === 'blocked'
        ? `Вашу організацію заблоковано, тому ${action} проєкти не можна.`
        : `${action[0].toUpperCase()}${action.slice(1)} проєкти можуть учасники організації з правом керувати проєктами.`
    return (
      <div className="mx-auto w-full max-w-xl p-4 text-black">
        <div
          data-testid="create-project-forbidden"
          className="rounded-lg border border-main bg-main-light p-6 text-center"
        >
          <p className="mb-1 text-base font-medium">
            {isPublishedEdit
              ? 'Редагування проєкту'
              : isEdit
                ? 'Редагування чернетки'
                : 'Створення проєкту'}{' '}
            недоступне
          </p>
          <p className="mb-4 text-sm text-black/70">{reason}</p>
          <Link
            to={organization ? '/projects' : '/organization/create'}
            className="inline-block rounded-lg bg-main px-4 py-2 text-sm font-medium text-black no-underline hover:bg-main-hover"
          >
            {organization ? 'До каталогу проєктів' : 'Створити організацію'}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-5xl p-4 text-black">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="font-head text-2xl font-normal text-main md:text-3xl">
          {isPublishedEdit
            ? 'Редагувати проєкт'
            : isEdit
              ? 'Редагувати чернетку'
              : 'Створити проєкт'}
        </h1>
        <button
          type="button"
          aria-label="Закрити"
          onClick={handleClose}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-peach text-black shadow-md transition hover:opacity-90"
        >
          <X className="h-6 w-6" aria-hidden="true" />
        </button>
      </div>

      {editing?.status === 'draft' && (
        <div
          role="status"
          className="mb-6 rounded-lg border border-main bg-main-light p-4 text-sm"
        >
          <p className="font-medium">Це чернетка</p>
          <p className="mt-1 text-black/70">
            Її бачать лише учасники організації, а в каталозі вона з’явиться
            після публікації. Для чернетки обов’язкова лише назва.
          </p>
          <Link
            to={`/organization/dashboard?tab=projects&status=draft&organization_id=${editing.organization_id}`}
            className="mt-2 inline-block font-medium text-main no-underline hover:underline"
          >
            Усі чернетки організації ›
          </Link>
        </div>
      )}

      {isPublishedEdit && (
        <div
          role="status"
          className="mb-6 rounded-lg border border-main bg-main-light p-4 text-sm"
        >
          <p className="font-medium">
            {isStarted ? 'Проєкт уже розпочався' : 'Проєкт опубліковано'}
          </p>
          <p data-testid="project-edit-status" className="mt-1 text-black/70">
            {isStarted
              ? 'Змінювати його вже не можна, а скасувати — поки подія не завершилася.'
              : 'Змінювати його можна до початку. Зміни одразу побачать волонтери.'}
          </p>
        </div>
      )}

      {notifiedText && (
        <p
          role="status"
          data-testid="schedule-change-warning"
          className="mb-6 rounded-lg border border-info bg-cream p-3 text-sm"
        >
          {notifiedText}
        </p>
      )}

      {/* Повне пояснення — тут, а під кнопками лише коротка причина, без повтору */}
      {!isPublishedEdit && !canPublish && (
        <div className="mb-6 rounded-lg border border-info bg-cream p-3 text-sm">
          {!isOrgRejected ? (
            <p>
              Організацію ще не підтверджено: можна зберігати чернетки, а
              публікація стане доступною після підтвердження.
            </p>
          ) : resubmitPath ? (
            <>
              <p>
                Заявку організації відхилено. Щоб публікувати проєкти, виправте
                дані організації й подайте заявку знову. Поки що можна зберігати
                чернетки.
              </p>
              <Link
                to={resubmitPath}
                className="mt-2 inline-block font-medium text-black underline hover:no-underline"
              >
                Виправити дані й подати знову ›
              </Link>
            </>
          ) : (
            <p>
              Заявку організації відхилено. Щоб публікувати проєкти, власник має
              виправити дані організації й подати заявку знову. Поки що можна
              зберігати чернетки.
            </p>
          )}
        </div>
      )}

      <form noValidate onSubmit={handleSubmit}>
        <fieldset
          disabled={isSubmitting || isStarted}
          className="m-0 flex min-w-0 flex-col gap-6 border-0 p-0"
        >
          <div className="grid gap-6 md:grid-cols-2">
            {/* Ліва колонка */}
            <div className="flex flex-col gap-4">
              <Field
                label="Назва проєкту"
                isRequired
                error={errors.title}
                hint={`${values.title.trim().length}/${TITLE_MAX}`}
              >
                <input
                  type="text"
                  value={values.title}
                  maxLength={TITLE_MAX + 20}
                  aria-invalid={Boolean(errors.title)}
                  placeholder="Волонтери"
                  onChange={(e) => update({ title: e.target.value })}
                  className={inputClass(Boolean(errors.title))}
                />
              </Field>

              <Field
                label="Опис проєкту"
                isRequired
                error={errors.description}
                hint={`${values.description.trim().length}/${DESCRIPTION_MAX}`}
              >
                <textarea
                  rows={5}
                  value={values.description}
                  aria-invalid={Boolean(errors.description)}
                  placeholder="Діяльність"
                  onChange={(e) => update({ description: e.target.value })}
                  className={inputClass(Boolean(errors.description))}
                />
              </Field>

              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={values.isOnline}
                  onChange={(e) => update({ isOnline: e.target.checked })}
                />
                Проєкт онлайн
              </label>

              {!values.isOnline && (
                <>
                  <div className="flex flex-col gap-1">
                    <span className="text-sm font-medium">
                      Локація (місто)
                      <span className="text-danger"> *</span>
                    </span>
                    <CityCombobox
                      cities={cities}
                      value={values.cityId}
                      onChange={(cityId) => update({ cityId })}
                      placeholder="Київ"
                      inputClassName={inputClass(Boolean(errors.cityId))}
                    />
                    {(errors.cityId ?? citiesError) && (
                      <span
                        role="alert"
                        className="text-xs font-medium text-danger"
                      >
                        {errors.cityId ?? citiesError}
                      </span>
                    )}
                  </div>
                  <Field label="Адреса" isRequired error={errors.address}>
                    <input
                      type="text"
                      value={values.address}
                      maxLength={ADDRESS_MAX}
                      aria-invalid={Boolean(errors.address)}
                      placeholder="вул. Волонтерська, 1"
                      onChange={(e) => update({ address: e.target.value })}
                      className={inputClass(Boolean(errors.address))}
                    />
                  </Field>
                </>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Початок"
                  isRequired
                  error={errors.startsAt}
                  hint="За київським часом"
                >
                  <input
                    type="datetime-local"
                    value={values.startsAt}
                    aria-invalid={Boolean(errors.startsAt)}
                    onChange={(e) => update({ startsAt: e.target.value })}
                    className={inputClass(Boolean(errors.startsAt))}
                  />
                </Field>
                <Field
                  label="Завершення"
                  isRequired
                  error={errors.endsAt}
                  hint="За київським часом"
                >
                  <input
                    type="datetime-local"
                    value={values.endsAt}
                    aria-invalid={Boolean(errors.endsAt)}
                    onChange={(e) => update({ endsAt: e.target.value })}
                    className={inputClass(Boolean(errors.endsAt))}
                  />
                </Field>
                <Field
                  label="Кількість місць"
                  isRequired
                  error={errors.capacity}
                  hint={
                    minCapacity > 0
                      ? `Скільки волонтерів можна прийняти; уже прийнято: ${minCapacity}`
                      : 'Скільки волонтерів можна прийняти'
                  }
                >
                  <input
                    type="number"
                    min={Math.max(1, minCapacity)}
                    value={values.capacity}
                    aria-invalid={Boolean(errors.capacity)}
                    placeholder="20"
                    onChange={(e) => update({ capacity: e.target.value })}
                    className={inputClass(Boolean(errors.capacity))}
                  />
                </Field>
                <Field
                  label="Години волонтерства"
                  isRequired
                  error={errors.volunteerHours}
                >
                  <input
                    type="text"
                    inputMode="decimal"
                    value={values.volunteerHours}
                    aria-invalid={Boolean(errors.volunteerHours)}
                    placeholder="4"
                    onChange={(e) => update({ volunteerHours: e.target.value })}
                    className={inputClass(Boolean(errors.volunteerHours))}
                  />
                </Field>
              </div>

              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={values.isAdultOnly}
                  onChange={(e) => update({ isAdultOnly: e.target.checked })}
                />
                18+ (лише для повнолітніх)
              </label>
            </div>

            {/* Права колонка */}
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <label htmlFor={photoInputId} className="text-sm font-medium">
                  Фото проєкту
                </label>
                {/* Поле під блоком попереднього перегляду: на нього клікає label */}
                <input
                  id={photoInputId}
                  type="file"
                  accept={PHOTO_TYPES.join(',')}
                  disabled={!canUploadPhoto || isCheckingPhoto}
                  aria-invalid={Boolean(photoError)}
                  onChange={(e) => void handlePhotoChange(e)}
                  className="peer sr-only"
                />
                <label
                  htmlFor={photoInputId}
                  aria-hidden="true"
                  className={`relative flex aspect-[2/1] items-center justify-center overflow-hidden rounded-lg border bg-main-light text-muted peer-focus-visible:ring-2 peer-focus-visible:ring-main ${
                    photoError ? 'border-danger' : 'border-transparent'
                  } ${
                    canUploadPhoto
                      ? 'cursor-pointer transition hover:brightness-95'
                      : 'cursor-not-allowed'
                  }`}
                >
                  {shownCover ? (
                    <img
                      src={shownCover}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="flex flex-col items-center gap-1 text-xs">
                      <Camera className="h-10 w-10" />
                      {canUploadPhoto &&
                        (isCheckingPhoto
                          ? 'Перевіряємо фото...'
                          : 'Обрати фото')}
                    </span>
                  )}
                </label>
                {shownCover && (
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="min-w-0 truncate text-black/70">
                      {photo ? photo.source.file.name : 'Збережене фото'}
                    </span>
                    {photo && (
                      <button
                        type="button"
                        data-testid="cover-recrop"
                        onClick={() =>
                          setCropTarget({
                            source: photo.source,
                            initial: photo.crop,
                          })
                        }
                        className="font-medium text-main hover:underline"
                      >
                        Змінити кадр
                      </button>
                    )}
                    {canUploadPhoto && (
                      <label
                        htmlFor={photoInputId}
                        className="cursor-pointer font-medium text-main hover:underline"
                      >
                        Замінити
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={removePhoto}
                      className="font-medium text-danger hover:underline"
                    >
                      Прибрати
                    </button>
                  </div>
                )}
                {photoError ? (
                  <span
                    role="alert"
                    className="text-xs font-medium text-danger"
                  >
                    {photoError}
                  </span>
                ) : (
                  <span className="text-xs text-muted">
                    {canUploadPhoto
                      ? `${PHOTO_HINT}. Після вибору оберете кадр 2:1 — так фото виглядатиме в каталозі й на сторінці проєкту`
                      : 'Фото можна додати після підтвердження організації'}
                  </span>
                )}
              </div>

              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="mb-1 text-sm font-medium">
                  Необхідний досвід волонтера
                  <span className="text-danger"> *</span>
                </legend>
                {EXPERIENCE_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="flex items-center gap-2 rounded-lg border border-main bg-main-light px-3 py-2 text-sm font-medium"
                  >
                    <input
                      type="radio"
                      name="experience"
                      value={option.value}
                      checked={values.experienceLevel === option.value}
                      onChange={() => update({ experienceLevel: option.value })}
                    />
                    {option.label}
                  </label>
                ))}
              </fieldset>
            </div>
          </div>

          {/* Категорії */}
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 text-sm font-medium">
              Теги категорій (до {MAX_CATEGORIES})
              <span className="text-danger"> *</span>
            </legend>
            {isCategoriesError && (
              <p className="text-xs font-medium text-danger">
                Не вдалося завантажити категорії. Оновіть сторінку.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {categoryItems.map((item) => {
                const isSelected = values.categories.includes(item.key)
                const isBlocked =
                  !isSelected && values.categories.length >= MAX_CATEGORIES
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={isBlocked}
                    onClick={() => toggleCategory(item.key)}
                    className={`rounded-md border border-main px-3 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      isSelected ? 'bg-main' : 'bg-white hover:bg-main-light'
                    }`}
                  >
                    {item.name}
                  </button>
                )
              })}
            </div>
            {errors.categories && (
              <span role="alert" className="text-xs font-medium text-danger">
                {errors.categories}
              </span>
            )}
          </fieldset>

          {/* Хештеги з підказками наявних у каталозі */}
          <div className="flex flex-col gap-2">
            {/* Назва поля — окремий label: список підказок не має потрапляти в доступну назву */}
            <div className="flex flex-col gap-1">
              <label htmlFor={tagInputId} className="text-sm font-medium">
                Хештеги (до {MAX_TAGS})
              </label>
              <div className="relative">
                <input
                  id={tagInputId}
                  type="text"
                  role="combobox"
                  aria-expanded={isSuggestionsOpen}
                  aria-controls={suggestionsId}
                  aria-autocomplete="list"
                  aria-activedescendant={
                    isSuggestionsOpen && activeSuggestion >= 0
                      ? `${suggestionsId}-${activeSuggestion}`
                      : undefined
                  }
                  autoComplete="off"
                  value={tagInput}
                  placeholder="Введіть тег і натисніть Enter"
                  onChange={(e) => {
                    setTagInput(e.target.value)
                    setTagError(null)
                    setActiveSuggestion(-1)
                    setIsTagFocused(true)
                  }}
                  onFocus={() => setIsTagFocused(true)}
                  onBlur={() => {
                    setIsTagFocused(false)
                    setActiveSuggestion(-1)
                  }}
                  onKeyDown={handleTagKeyDown}
                  className={inputClass(Boolean(tagError ?? errors.tags))}
                />
                {isSuggestionsOpen && (
                  <ul
                    id={suggestionsId}
                    role="listbox"
                    aria-label="Наявні хештеги"
                    className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-[5px] border border-sky-300 bg-white py-1 text-xs shadow-lg"
                  >
                    {suggestions.map((item, index) => (
                      <li
                        key={item.tag}
                        id={`${suggestionsId}-${index}`}
                        role="option"
                        aria-selected={index === activeSuggestion}
                        // mousedown, а не click: інакше blur поля закриє список раніше
                        onMouseDown={(e) => {
                          e.preventDefault()
                          addTag(item.tag)
                        }}
                        onMouseEnter={() => setActiveSuggestion(index)}
                        className={`flex cursor-pointer justify-between gap-2 px-3 py-1.5 ${
                          index === activeSuggestion ? 'bg-main-light' : ''
                        }`}
                      >
                        <span className="truncate">#{item.tag}</span>
                        <span className="shrink-0 text-gray-400">
                          {item.projects_count}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            {(tagError ?? errors.tags) && (
              <span role="alert" className="text-xs font-medium text-danger">
                {tagError ?? errors.tags}
              </span>
            )}
            <div className="flex flex-wrap gap-2">
              {values.tags.map((tag) => (
                <span
                  key={tag}
                  className="flex items-center gap-1 rounded-md border border-main bg-white px-2 py-1 text-xs"
                >
                  #{tag}
                  <button
                    type="button"
                    aria-label={`Прибрати тег ${tag}`}
                    onClick={() =>
                      update({ tags: values.tags.filter((t) => t !== tag) })
                    }
                    className="font-medium text-danger"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>

          {submitError && (
            <p role="alert" className="text-sm font-medium text-danger">
              {submitError}
            </p>
          )}

          {isPublishedEdit ? (
            // Розпочатий проєкт не змінюється: його кнопка скасування — під формою, бо
            // поля вимкнено разом із fieldset
            !isStarted && (
              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  className="rounded-xl bg-main px-6 py-3 text-sm font-medium shadow-md transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting ? 'Зберігаємо...' : 'Зберегти зміни'}
                </button>
                {cancelButton}
              </div>
            )
          ) : (
            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={!canPublish}
                aria-describedby={canPublish ? undefined : publishHintId}
                className="rounded-xl bg-main px-6 py-3 text-sm font-medium shadow-md transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting && submittingMode === 'published'
                  ? 'Публікуємо...'
                  : 'Опублікувати проєкт'}
              </button>
              <button
                type="button"
                onClick={() => submit('draft')}
                className="rounded-xl border border-main bg-white px-6 py-3 text-sm font-medium shadow-md transition hover:bg-main-light disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting && submittingMode === 'draft'
                  ? 'Зберігаємо...'
                  : isEdit
                    ? 'Зберегти чернетку'
                    : 'Зберегти як чернетку'}
              </button>
              {/*
                Не підказка при наведенні: на телефоні її не видно. Лише причина: що робити,
                пояснює плашка над формою
              */}
              {!canPublish && (
                <p
                  id={publishHintId}
                  className="w-full text-sm text-muted-strong"
                >
                  {isOrgRejected
                    ? 'Публікація недоступна: заявку організації відхилено.'
                    : 'Публікація недоступна: організацію ще не підтверджено.'}
                </p>
              )}
            </div>
          )}
        </fieldset>
      </form>

      {isStarted && cancelButton && (
        <div className="mt-6 flex flex-wrap gap-3">{cancelButton}</div>
      )}

      {isConfirmingPublish && (
        <ConfirmDialog
          title="Опублікувати проєкт?"
          confirmLabel="Опублікувати"
          cancelLabel="Ще ні"
          tone="primary"
          onConfirm={() => submit('published')}
          onCancel={() => setIsConfirmingPublish(false)}
        >
          «{values.title.trim()}» одразу з’явиться в каталозі, і волонтери
          зможуть подавати заявки. Повернути проєкт у чернетки вже не можна.
        </ConfirmDialog>
      )}

      {isConfirmingSchedule && (
        <ConfirmDialog
          title="Зберегти зміни й сповістити волонтерів?"
          confirmLabel="Зберегти й сповістити"
          cancelLabel="Ще ні"
          tone="primary"
          onConfirm={() => submit('published')}
          onCancel={() => setIsConfirmingSchedule(false)}
        >
          {notifiedText}
        </ConfirmDialog>
      )}

      {cropTarget && (
        <CoverCropDialog
          src={cropTarget.source.url}
          imageWidth={cropTarget.source.width}
          imageHeight={cropTarget.source.height}
          initial={cropTarget.initial}
          isPending={isCropping}
          onConfirm={(area, crop) => void confirmCrop(area, crop)}
          onCancel={closeCrop}
        />
      )}

      {isCancelOpen && (
        <CancelProjectDialog
          isPending={cancelMutation.isPending}
          error={cancelError}
          onConfirm={cancelProject}
          onClose={() => setIsCancelOpen(false)}
        />
      )}

      <UnsavedChangesDialog blocker={blocker}>
        {isPublishedEdit
          ? 'Незбережені зміни буде втрачено.'
          : 'Незбережені зміни буде втрачено. Щоб повернутися до них пізніше, збережіть чернетку.'}
      </UnsavedChangesDialog>
    </div>
  )
}

/** Створення проєкту від імені активної організації: /organization/projects/create */
export const CreateProjectPage = () => <ProjectFormPage />

/**
 * Редагування збереженого проєкту — чернетки чи опублікованого:
 * /organization/projects/:id/edit (EditProjectPage)
 */
export const EditProjectForm = ({ project }: { project: ProjectDetail }) => (
  // Інший проєкт — нова форма з його значеннями
  <ProjectFormPage key={project.id} editing={project} />
)

export default CreateProjectPage
