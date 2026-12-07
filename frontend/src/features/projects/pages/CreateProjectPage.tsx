import { useMemo, useState } from 'react'
import type { FormEvent, KeyboardEvent, ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, X } from 'lucide-react'
import { useToast } from '@/components/feedback/useToast'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useAuth } from '@/features/auth/hooks'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import { useCities } from '@/features/cities/hooks'
import { canEditOrganization } from '@/features/organizations/utils'
import { useActiveOrganization } from '@/features/users/profileMode'
import {
  apiErrorField,
  apiErrorText,
  formatApiErrors,
  getApiErrorMessage,
  getApiErrors,
} from '@/lib/errors'
import type { ApiErrorItem, ApiErrorMessages } from '@/lib/errors'
import type {
  ExperienceLevel,
  ProjectCategory,
  ProjectDetail,
} from '@/types/project'
import { createProject } from '../api'
import type { ProjectPayload } from '../api'
import { CancelProjectDialog } from '../components/CancelProjectDialog'
import { useCategories } from '../hooks'
import type { ProjectUpdatePayload } from '../manage/api'
import { useCancelProject, useUpdateProject } from '../manage/hooks'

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

const EXPERIENCE_OPTIONS: { value: ExperienceLevel; label: string }[] = [
  { value: 'novice', label: 'Без досвіду (новачок)' },
  { value: 'interested', label: 'Зацікавлений' },
  { value: 'amateur', label: 'Базовий досвід (аматор)' },
  { value: 'experienced', label: 'Досвідчений' },
  { value: 'pro', label: 'Потрібен спеціальний досвід (профі)' },
]

const STATUS_CHIPS: Record<string, { label: string; className: string }> = {
  draft: { label: 'Чернетка', className: 'bg-[#DCECFF]' },
  published: { label: 'Опубліковано', className: 'bg-[#B5F291]' },
  cancelled: { label: 'Скасовано', className: 'bg-[#E14848]/20' },
  completed: { label: 'Завершено', className: 'bg-info' },
}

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

const pad = (n: number) => String(n).padStart(2, '0')

/** ISO → значення для datetime-local (місцевий час) */
const toLocalInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const toFormValues = (p: ProjectDetail): FormValues => ({
  title: p.title,
  description: p.description ?? '',
  startsAt: toLocalInput(p.starts_at),
  endsAt: toLocalInput(p.ends_at),
  isOnline: p.is_online,
  cityId: p.city_id ?? '',
  address: p.address ?? '',
  capacity: p.capacity !== null ? String(p.capacity) : '',
  volunteerHours:
    p.volunteer_hours !== null ? String(Number(p.volunteer_hours)) : '',
  isAdultOnly: p.is_adult_only,
  experienceLevel: p.experience_level,
  categories: p.categories,
  tags: p.tags,
})

const normalizeTag = (raw: string) =>
  raw.trim().replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '_')

const parseHours = (value: string) => Number(value.replace(',', '.'))

/**
 * Для чернетки обов'язкова лише назва, а заповнені поля мають бути коректними.
 * Для публікації обов'язкові всі поля, які вимагає бекенд. minCapacity — скільки
 * місць уже зайнято прийнятими волонтерами (зменшити нижче не можна).
 */
const validate = (
  values: FormValues,
  mode: SaveMode,
  minCapacity = 1,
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

  if (isPublish && !values.startsAt) {
    errors.startsAt = 'Вкажіть дату й час початку'
  }
  if (isPublish && !values.endsAt) {
    errors.endsAt = 'Вкажіть дату й час завершення'
  }
  if (
    values.startsAt &&
    values.endsAt &&
    new Date(values.endsAt) <= new Date(values.startsAt)
  ) {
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
  return {
    status: mode,
    title: values.title.trim(),
    ...(description ? { description } : {}),
    ...(values.startsAt
      ? { starts_at: new Date(values.startsAt).toISOString() }
      : {}),
    ...(values.endsAt
      ? { ends_at: new Date(values.endsAt).toISOString() }
      : {}),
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

/** Лише поля, які змінились порівняно з початковими значеннями (PATCH) */
const buildUpdatePayload = (
  values: FormValues,
  initial: FormValues,
): ProjectUpdatePayload => {
  const next: Record<string, unknown> = { ...buildPayload(values, 'published') }
  const base: Record<string, unknown> = {
    ...buildPayload(initial, 'published'),
  }
  const diff: Record<string, unknown> = {}
  for (const key of Object.keys(next)) {
    if (key === 'status') continue
    if (JSON.stringify(next[key]) !== JSON.stringify(base[key])) {
      diff[key] = next[key]
    }
  }
  return diff as ProjectUpdatePayload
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
  not_authenticated: 'Увійдіть, щоб зберегти проєкт',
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

/**
 * Форма проєкту: створення (/organization/projects/create) і, з пропом project,
 * редагування (/organization/projects/:id/edit) та скасування.
 */
export const CreateProjectPage = ({ project }: { project?: ProjectDetail }) => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const { isLoading: isAuthLoading } = useAuth()
  // Організація, обрана в меню (SCRUM-158); без вибору — за замовчуванням
  const { organization, isLoading: isOrgsLoading } = useActiveOrganization()
  const { cities, error: citiesError } = useCities()
  const { data: categoryItems = [], isError: isCategoriesError } =
    useCategories()

  const isEdit = Boolean(project)
  const initial = useMemo(
    () => (project ? toFormValues(project) : INITIAL_VALUES),
    [project],
  )
  const [values, setValues] = useState<FormValues>(initial)
  const [errors, setErrors] = useState<FormErrors>({})
  const [attemptedMode, setAttemptedMode] = useState<SaveMode | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [savedDraft, setSavedDraft] = useState<SavedDraft | null>(null)
  const [tagInput, setTagInput] = useState('')
  const [tagError, setTagError] = useState<string | null>(null)
  const [confirmSchedule, setConfirmSchedule] = useState(false)
  const [showCancel, setShowCancel] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [now] = useState(() => Date.now())

  const canCreate = canEditOrganization(organization)
  // Публікувати можуть лише підтверджені організації, а чернетки — будь-які
  const canPublish = organization?.status === 'approved'
  // Редагувати можна лише проєкт своєї обраної організації
  const isOwnProject =
    !project || Number(organization?.id) === project.organization_id

  // Завершені, скасовані й уже розпочаті проєкти лише для перегляду
  const hasStarted = Boolean(
    project &&
    project.status === 'published' &&
    project.starts_at &&
    new Date(project.starts_at).getTime() <= now,
  )
  const isFinished =
    project?.status === 'completed' || project?.status === 'cancelled'
  const isLocked = isEdit && (isFinished || hasStarted)
  const lockReason = isFinished
    ? project?.status === 'cancelled'
      ? 'Проєкт скасовано: редагувати його не можна.'
      : 'Проєкт завершено: редагувати його не можна.'
    : 'Проєкт уже розпочався: редагувати його не можна.'
  const minCapacity = project?.accepted_count ?? 1

  // Зміна дати, часу чи місця: усі учасники й заявники отримають сповіщення
  const scheduleChanged =
    isEdit &&
    (values.startsAt !== initial.startsAt ||
      values.endsAt !== initial.endsAt ||
      values.isOnline !== initial.isOnline ||
      values.cityId !== initial.cityId ||
      values.address.trim() !== initial.address.trim())

  const handleSubmitError = (error: unknown) => {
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
  }

  const createMutation = useMutation({
    mutationFn: createProject,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] })
      void queryClient.invalidateQueries({ queryKey: ['organizations'] })

      if (created.status === 'draft') {
        // Чернетку не видно на публічній сторінці, тому лишаємося на формі
        setSavedDraft({
          title: created.title,
          organizationId: created.organization_id,
        })
        setValues(INITIAL_VALUES)
        setErrors({})
        setAttemptedMode(null)
        setSubmitError(null)
        setTagInput('')
        setTagError(null)
        showToast('Чернетку збережено')
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }

      showToast('Проєкт опубліковано')
      void navigate(`/organizations/${created.organization_id}`)
    },
    onError: handleSubmitError,
  })
  const updateMutation = useUpdateProject(project?.id ?? 0)
  const cancelMutation = useCancelProject(project?.id ?? 0)

  const isSubmitting = createMutation.isPending || updateMutation.isPending
  const submittingMode = createMutation.variables?.status

  const isDirty =
    tagInput.trim() !== '' || JSON.stringify(values) !== JSON.stringify(initial)

  const validationMode: SaveMode =
    isEdit && project?.status === 'draft' ? 'draft' : 'published'

  // Після першої спроби збереження помилки оновлюються під час введення
  const update = (patch: Partial<FormValues>) => {
    const next = { ...values, ...patch }
    setValues(next)
    if (attemptedMode) setErrors(validate(next, attemptedMode, minCapacity))
  }

  const submit = (mode: SaveMode) => {
    setSavedDraft(null)
    setAttemptedMode(mode)
    const found = validate(values, mode, minCapacity)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setSubmitError(null)
    createMutation.mutate({
      ...buildPayload(values, mode),
      ...(organization ? { organization_id: organization.id } : {}),
    })
  }

  const runUpdate = () => {
    if (!project) return
    const payload = buildUpdatePayload(values, initial)
    if (Object.keys(payload).length === 0) {
      showToast('Змін немає')
      return
    }
    setSubmitError(null)
    updateMutation.mutate(payload, {
      onSuccess: () => {
        showToast('Зміни збережено')
        void navigate(`/projects/${project.id}`)
      },
      onError: handleSubmitError,
    })
  }

  const submitEdit = () => {
    setAttemptedMode(validationMode)
    const found = validate(values, validationMode, minCapacity)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    if (scheduleChanged) setConfirmSchedule(true)
    else runUpdate()
  }

  const doCancel = (reason: string) => {
    if (!project) return
    setCancelError(null)
    cancelMutation.mutate(reason, {
      onSuccess: () => {
        showToast('Проєкт скасовано')
        void navigate(`/projects/${project.id}`)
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isEdit) submitEdit()
    else submit(canPublish ? 'published' : 'draft')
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

  const addTag = () => {
    const tag = normalizeTag(tagInput)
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
  }

  const handleTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      addTag()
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

  // Форма лише для власника чи адміністратора організації проєкту
  if (!canCreate || !isOwnProject) {
    const reason = !organization
      ? 'У вас ще немає організації. Створіть її, щоб публікувати проєкти.'
      : !isOwnProject
        ? 'Цей проєкт належить іншій організації. Оберіть її в меню профілю.'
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
            {isEdit ? 'Редагування недоступне' : 'Створення проєкту недоступне'}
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

  const chip = project ? STATUS_CHIPS[project.status] : undefined

  return (
    <div className="mx-auto w-full max-w-5xl p-4 text-black">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-medium text-main">
            {isEdit ? 'Редагувати проєкт' : 'Створити проєкт'}
          </h1>
          {chip && (
            <span
              data-testid="project-status-chip"
              className={`rounded-[5px] px-3 py-0.5 text-sm ${chip.className}`}
            >
              {chip.label}
            </span>
          )}
        </div>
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

      {!isEdit && !canPublish && (
        <p className="mb-6 rounded-lg border border-info bg-cream p-3 text-sm">
          Організацію ще не підтверджено: можна зберігати чернетки, а публікація
          стане доступною після підтвердження.
        </p>
      )}

      {isLocked && (
        <p
          role="status"
          data-testid="project-readonly-note"
          className="mb-6 rounded-lg border border-info bg-cream p-3 text-sm"
        >
          {lockReason}
        </p>
      )}

      {scheduleChanged && !isLocked && (
        <p
          role="status"
          data-testid="schedule-change-warning"
          className="mb-6 rounded-lg border border-info bg-cream p-3 text-sm"
        >
          Ви змінюєте дату, час або місце проєкту: усі учасники й заявники
          отримають про це сповіщення.
        </p>
      )}

      <form noValidate onSubmit={handleSubmit}>
        <fieldset
          disabled={isSubmitting || isLocked}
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
                <Field label="Початок" isRequired error={errors.startsAt}>
                  <input
                    type="datetime-local"
                    value={values.startsAt}
                    aria-invalid={Boolean(errors.startsAt)}
                    onChange={(e) => update({ startsAt: e.target.value })}
                    className={inputClass(Boolean(errors.startsAt))}
                  />
                </Field>
                <Field label="Завершення" isRequired error={errors.endsAt}>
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
                    isEdit && minCapacity > 0
                      ? `Уже прийнято: ${minCapacity}`
                      : undefined
                  }
                >
                  <input
                    type="number"
                    min={minCapacity}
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
                <span className="text-sm font-medium">Фото проєкту</span>
                <div className="flex h-40 items-center justify-center rounded-lg bg-[#DCECFF] text-[#8B99AA]">
                  <Camera className="h-10 w-10" aria-hidden="true" />
                </div>
                <span className="text-xs text-[#8B99AA]">
                  Завантаження фото з’явиться пізніше
                </span>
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

          {/* Хештеги */}
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">
                Хештеги (до {MAX_TAGS})
              </span>
              <input
                type="text"
                value={tagInput}
                placeholder="Введіть тег і натисніть Enter"
                onChange={(e) => {
                  setTagInput(e.target.value)
                  setTagError(null)
                }}
                onKeyDown={handleTagKeyDown}
                className={inputClass(Boolean(tagError ?? errors.tags))}
              />
            </label>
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

          {!isLocked && (
            <div className="flex flex-wrap gap-3">
              {isEdit ? (
                <>
                  <button
                    type="submit"
                    className="rounded-xl bg-main px-6 py-3 text-sm font-medium shadow-md transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {updateMutation.isPending
                      ? 'Зберігаємо...'
                      : 'Зберегти зміни'}
                  </button>
                  {project?.status === 'published' && (
                    <button
                      type="button"
                      data-testid="cancel-project-button"
                      onClick={() => {
                        setCancelError(null)
                        setShowCancel(true)
                      }}
                      className="rounded-xl border border-[#E14848] bg-white px-6 py-3 text-sm font-medium text-[#E14848] shadow-md transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Скасувати проєкт
                    </button>
                  )}
                </>
              ) : (
                <>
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
                </>
              )}
            </div>
          )}
        </fieldset>
      </form>

      {confirmSchedule && (
        <ConfirmDialog
          title="Змінити дату, час або місце?"
          confirmLabel="Зберегти й сповістити"
          pendingLabel="Зберігаємо..."
          tone="primary"
          isPending={updateMutation.isPending}
          onConfirm={() => {
            setConfirmSchedule(false)
            runUpdate()
          }}
          onCancel={() => setConfirmSchedule(false)}
        >
          Усі учасники й заявники проєкту отримають сповіщення про цю зміну.
        </ConfirmDialog>
      )}

      {showCancel && (
        <CancelProjectDialog
          isPending={cancelMutation.isPending}
          error={cancelError}
          onConfirm={doCancel}
          onClose={() => setShowCancel(false)}
        />
      )}
    </div>
  )
}

export default CreateProjectPage
