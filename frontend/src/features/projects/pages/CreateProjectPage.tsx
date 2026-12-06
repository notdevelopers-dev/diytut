import { useEffect, useId, useState } from 'react'
import type { ChangeEvent, FormEvent, KeyboardEvent, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, X } from 'lucide-react'
import { useToast } from '@/components/feedback/useToast'
import { useAuth } from '@/features/auth/hooks'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import { useCities } from '@/features/cities/hooks'
import { canEditOrganization } from '@/features/organizations/utils'
import { useActiveOrganization } from '@/features/users/profileMode'
import { useDebounce } from '@/hooks/useDebounce'
import {
  apiErrorField,
  apiErrorText,
  formatApiErrors,
  getApiErrorMessage,
  getApiErrors,
} from '@/lib/errors'
import type { ApiErrorItem, ApiErrorMessages } from '@/lib/errors'
import { kyivToIso } from '@/lib/kyiv-time'
import type { ExperienceLevel, Project, ProjectCategory } from '@/types/project'
import { createProject, uploadProjectPhoto } from '../api'
import type { ProjectPayload } from '../api'
import { useCategories, useTagSuggestions } from '../hooks'

type SaveMode = 'draft' | 'published'

const TITLE_MIN = 5
const TITLE_MAX = 100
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

interface PhotoDraft {
  file: File
  /** blob:-адреса для попереднього перегляду; звільняється при заміні чи прибиранні */
  previewUrl: string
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

/** Перевірка фото до відправлення: текст помилки або null, якщо фото підходить */
const checkPhoto = async (file: File, url: string): Promise<string | null> => {
  if (!PHOTO_TYPES.includes(file.type)) {
    return 'Підтримуються лише зображення JPEG, PNG і WebP'
  }
  if (file.size > PHOTO_MAX_BYTES) {
    return `Файл має бути не більшим за ${PHOTO_MAX_MB} МБ`
  }
  try {
    const { width, height } = await readImageSize(url)
    if (width * height > PHOTO_MAX_PIXELS) {
      return 'Зображення має бути не більшим за 60 Мп'
    }
    if (width < PHOTO_MIN_WIDTH || height < PHOTO_MIN_HEIGHT) {
      return `Зображення має бути щонайменше ${PHOTO_MIN_WIDTH}×${PHOTO_MIN_HEIGHT} px (це — ${width}×${height})`
    }
  } catch {
    return 'Не вдалося прочитати зображення. Оберіть інший файл'
  }
  return null
}

/**
 * Для чернетки обов'язкова лише назва, а заповнені поля мають бути коректними.
 * Для публікації обов'язкові всі поля, які вимагає бекенд.
 */
const validate = (values: FormValues, mode: SaveMode): FormErrors => {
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
    const text = key === undefined ? undefined : apiErrorText(item)
    if (key !== undefined && text !== undefined) fields[key] ??= text
    else unplaced.push(item)
  }
  return {
    fields,
    general: formatApiErrors(unplaced, { messages: SUBMIT_MESSAGES }),
  }
}

const inputClass = (hasError: boolean) =>
  `w-full rounded-lg border bg-[#DCECFF] px-3 py-2 text-sm text-black placeholder:text-[#8B99AA] focus:ring-2 focus:ring-main focus:outline-none ${
    hasError ? 'border-[#E14848]' : 'border-main'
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
      {isRequired && <span className="text-[#E14848]"> *</span>}
    </span>
    {children}
    {hint && !error && <span className="text-xs text-[#8B99AA]">{hint}</span>}
    {error && (
      <span role="alert" className="text-xs font-medium text-[#E14848]">
        {error}
      </span>
    )}
  </label>
)

interface SavedDraft {
  title: string
  organizationId: number
}

interface SaveVariables {
  payload: ProjectPayload
  photo: File | null
}

interface SaveResult {
  project: Project
  /** Проєкт створено, але фото не прийнято: текст причини */
  photoError: string | null
}

/**
 * Фото завантажується окремим запитом, бо йому потрібен id проєкту. Якщо фото не
 * прийнято, проєкт уже створено: повторне надсилання форми створило б дублікат,
 * тож про фото лише повідомляємо
 */
const saveProject = async ({
  payload,
  photo,
}: SaveVariables): Promise<SaveResult> => {
  const project = await createProject(payload)
  if (!photo) return { project, photoError: null }
  try {
    const withPhoto = await uploadProjectPhoto(project.id, photo)
    return { project: withPhoto, photoError: null }
  } catch (error) {
    return {
      project,
      photoError: getApiErrorMessage(error, 'Не вдалося завантажити фото'),
    }
  }
}

export const CreateProjectPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const { isLoading: isAuthLoading } = useAuth()
  // Організація, обрана в меню (SCRUM-158); без вибору — за замовчуванням
  const { organization, isLoading: isOrgsLoading } = useActiveOrganization()
  const { cities, error: citiesError } = useCities()
  const { data: categoryItems = [], isError: isCategoriesError } =
    useCategories()

  const [values, setValues] = useState<FormValues>(INITIAL_VALUES)
  const [errors, setErrors] = useState<FormErrors>({})
  const [attemptedMode, setAttemptedMode] = useState<SaveMode | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [savedDraft, setSavedDraft] = useState<SavedDraft | null>(null)
  const [tagInput, setTagInput] = useState('')
  const [tagError, setTagError] = useState<string | null>(null)
  const [isTagFocused, setIsTagFocused] = useState(false)
  // Виділена підказка прив'язана до списку, у якому її обрано: коли дебаунсований запит
  // повертає інший список, виділення скидається, а не перескакує на інший тег
  const [activeState, setActiveState] = useState({ key: '', index: -1 })
  const [photo, setPhoto] = useState<PhotoDraft | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [isCheckingPhoto, setIsCheckingPhoto] = useState(false)
  const suggestionsId = useId()
  const tagInputId = useId()
  const photoInputId = useId()

  const canCreate = canEditOrganization(organization)
  // Публікувати можуть лише підтверджені організації, а чернетки — будь-які
  const canPublish = organization?.status === 'approved'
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

  const mutation = useMutation({
    mutationFn: saveProject,
    onSuccess: ({ project, photoError: uploadError }) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      void queryClient.invalidateQueries({ queryKey: ['organizations'] })
      if (uploadError) {
        // Без обіцянки додати фото пізніше: опублікований проєкт в інтерфейсі не редагується
        showToast(
          project.status === 'draft'
            ? `Чернетку збережено без фото: ${uploadError}`
            : `Проєкт опубліковано без фото: ${uploadError}`,
          'error',
        )
      }

      if (project.status === 'draft') {
        // Чернетку не видно на публічній сторінці, тому лишаємося на формі
        setSavedDraft({
          title: project.title,
          organizationId: project.organization_id,
        })
        setValues(INITIAL_VALUES)
        setErrors({})
        setAttemptedMode(null)
        setSubmitError(null)
        setTagInput('')
        setTagError(null)
        setPhoto(null)
        setPhotoError(null)
        showToast('Чернетку збережено')
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }

      showToast('Проєкт опубліковано')
      void navigate(`/organizations/${project.organization_id}`)
    },
    onError: (error: unknown) => {
      const { fields, general } = parseApiErrors(error)
      setErrors(fields)
      setSubmitError(
        general ??
          (Object.keys(fields).length > 0
            ? 'Виправте виділені поля'
            : getApiErrorMessage(
                error,
                'Не вдалося зберегти проєкт. Спробуйте ще раз',
                { messages: SUBMIT_MESSAGES },
              )),
      )
    },
  })

  const isSubmitting = mutation.isPending
  const submittingMode = mutation.variables?.payload.status

  const isDirty =
    tagInput.trim() !== '' ||
    photo !== null ||
    JSON.stringify(values) !== JSON.stringify(INITIAL_VALUES)

  // Після першої спроби збереження помилки оновлюються під час введення
  const update = (patch: Partial<FormValues>) => {
    const next = { ...values, ...patch }
    setValues(next)
    if (attemptedMode) setErrors(validate(next, attemptedMode))
  }

  const submit = (mode: SaveMode) => {
    setSavedDraft(null)
    setAttemptedMode(mode)
    const found = validate(values, mode)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setSubmitError(null)
    mutation.mutate({
      payload: {
        ...buildPayload(values, mode),
        ...(organization ? { organization_id: organization.id } : {}),
      },
      photo: canUploadPhoto && photo ? photo.file : null,
    })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    submit(canPublish ? 'published' : 'draft')
  }

  const handleClose = () => {
    if (
      isDirty &&
      !window.confirm('Закрити форму? Введені дані буде втрачено.')
    ) {
      return
    }
    void navigate(-1)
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
    const previewUrl = URL.createObjectURL(file)
    setIsCheckingPhoto(true)
    const problem = await checkPhoto(file, previewUrl)
    setIsCheckingPhoto(false)
    if (problem) {
      URL.revokeObjectURL(previewUrl)
      setPhotoError(problem)
      return
    }
    setPhotoError(null)
    setPhoto({ file, previewUrl })
  }

  const removePhoto = () => {
    setPhoto(null)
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
      <div className="mx-auto w-full max-w-5xl p-4 text-sm text-[#8B99AA]">
        Завантаження...
      </div>
    )
  }

  // Форма лише для власника чи адміністратора організації
  if (!canCreate) {
    const reason = !organization
      ? 'У вас ще немає організації. Створіть її, щоб публікувати проєкти.'
      : organization.status === 'blocked'
        ? 'Вашу організацію заблоковано, тому створювати проєкти не можна.'
        : 'Створювати проєкти можуть лише власник або адміністратор організації.'
    return (
      <div className="mx-auto w-full max-w-xl p-4 text-black">
        <div
          data-testid="create-project-forbidden"
          className="rounded-lg border border-main bg-[#DCECFF] p-6 text-center"
        >
          <p className="mb-1 text-base font-medium">
            Створення проєкту недоступне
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
        <h1 className="text-2xl font-medium text-main">Створити проєкт</h1>
        <button
          type="button"
          aria-label="Закрити"
          onClick={handleClose}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-peach text-black shadow-md transition hover:opacity-90"
        >
          <X className="h-6 w-6" aria-hidden="true" />
        </button>
      </div>

      {savedDraft && (
        <div
          role="status"
          className="mb-6 rounded-lg border border-main bg-[#DCECFF] p-4 text-sm"
        >
          <p className="font-medium">Чернетку «{savedDraft.title}» збережено</p>
          <p className="mt-1 text-black/70">
            Вона видима лише вашій організації й не з’являється в каталозі, доки
            її не опубліковано. Форму очищено, тож можна створити наступний
            проєкт. Керувати чернетками можна буде в кабінеті організації.
          </p>
          <Link
            to={`/organizations/${savedDraft.organizationId}`}
            className="mt-2 inline-block font-medium text-main no-underline hover:underline"
          >
            До сторінки організації ›
          </Link>
        </div>
      )}

      {!canPublish && (
        <p className="mb-6 rounded-lg border border-info bg-cream p-3 text-sm">
          Організацію ще не підтверджено: можна зберігати чернетки, а публікація
          стане доступною після підтвердження.
        </p>
      )}

      <form noValidate onSubmit={handleSubmit}>
        <fieldset
          disabled={isSubmitting}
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
                      <span className="text-[#E14848]"> *</span>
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
                        className="text-xs font-medium text-[#E14848]"
                      >
                        {errors.cityId ?? citiesError}
                      </span>
                    )}
                  </div>
                  <Field label="Адреса" isRequired error={errors.address}>
                    <input
                      type="text"
                      value={values.address}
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
                  hint="Скільки волонтерів можна прийняти"
                >
                  <input
                    type="number"
                    min={1}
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
                  className={`relative flex aspect-[130/63] items-center justify-center overflow-hidden rounded-lg border bg-[#DCECFF] text-[#8B99AA] peer-focus-visible:ring-2 peer-focus-visible:ring-main ${
                    photoError ? 'border-[#E14848]' : 'border-transparent'
                  } ${
                    canUploadPhoto
                      ? 'cursor-pointer transition hover:brightness-95'
                      : 'cursor-not-allowed'
                  }`}
                >
                  {photo ? (
                    <img
                      src={photo.previewUrl}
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
                {photo && (
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="min-w-0 truncate text-black/70">
                      {photo.file.name}
                    </span>
                    <label
                      htmlFor={photoInputId}
                      className="cursor-pointer font-medium text-main hover:underline"
                    >
                      Замінити
                    </label>
                    <button
                      type="button"
                      onClick={removePhoto}
                      className="font-medium text-[#E14848] hover:underline"
                    >
                      Прибрати
                    </button>
                  </div>
                )}
                {photoError ? (
                  <span
                    role="alert"
                    className="text-xs font-medium text-[#E14848]"
                  >
                    {photoError}
                  </span>
                ) : (
                  <span className="text-xs text-[#8B99AA]">
                    {canUploadPhoto
                      ? `${PHOTO_HINT}. Фото стане обкладинкою в каталозі`
                      : 'Фото можна додати після підтвердження організації'}
                  </span>
                )}
              </div>

              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="mb-1 text-sm font-medium">
                  Необхідний досвід волонтера
                  <span className="text-[#E14848]"> *</span>
                </legend>
                {EXPERIENCE_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className="flex items-center gap-2 rounded-lg border border-main bg-[#DCECFF] px-3 py-2 text-sm font-medium"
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
              <span className="text-[#E14848]"> *</span>
            </legend>
            {isCategoriesError && (
              <p className="text-xs font-medium text-[#E14848]">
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
                      isSelected ? 'bg-main' : 'bg-white hover:bg-[#DCECFF]'
                    }`}
                  >
                    {item.name}
                  </button>
                )
              })}
            </div>
            {errors.categories && (
              <span role="alert" className="text-xs font-medium text-[#E14848]">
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
                          index === activeSuggestion ? 'bg-[#DCECFF]' : ''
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
              <span role="alert" className="text-xs font-medium text-[#E14848]">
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
                    className="font-medium text-[#E14848]"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>

          {submitError && (
            <p role="alert" className="text-sm font-medium text-[#E14848]">
              {submitError}
            </p>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={!canPublish}
              title={
                canPublish
                  ? undefined
                  : 'Публікація стане доступною після підтвердження організації'
              }
              className="rounded-xl bg-main px-6 py-3 text-sm font-medium shadow-md transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting && submittingMode === 'published'
                ? 'Публікуємо...'
                : 'Опублікувати проєкт'}
            </button>
            <button
              type="button"
              onClick={() => submit('draft')}
              className="rounded-xl border border-main bg-white px-6 py-3 text-sm font-medium shadow-md transition hover:bg-[#DCECFF] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting && submittingMode === 'draft'
                ? 'Зберігаємо...'
                : 'Зберегти як чернетку'}
            </button>
          </div>
        </fieldset>
      </form>
    </div>
  )
}

export default CreateProjectPage
