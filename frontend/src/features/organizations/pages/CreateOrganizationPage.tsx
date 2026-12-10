import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom'
import { FileText, Trash2 } from 'lucide-react'
import { RetryNotice, useToast } from '@/components/feedback'
import {
  Breadcrumbs,
  ConfirmDialog,
  PageHeader,
  pageColumnsClass,
  pageContainerClass,
} from '@/components/ui'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import { useCities } from '@/features/cities/hooks'
import type { OrganizationDraft } from '@/features/organizations/api'
import { FormField } from '@/features/organizations/components/OrganizationFormControls'
import { OrganizationLinksSection } from '@/features/organizations/components/OrganizationLinksSection'
import {
  WEBSITE_FIELD_ID,
  fieldDescribedBy,
  formButtonClass,
  formInputClass,
  formTextareaClass,
  socialLinkFieldId,
} from '@/features/organizations/components/organizationFormStyles'
import { ReviewStepsCard } from '@/features/organizations/components/ReviewStepsCard'
import {
  useCreateOrganization,
  useDeleteOrganizationDraft,
  useForgetOrganizationDraft,
  useOrganizationDraft,
  useOrganizationDrafts,
  useSaveOrganizationDraft,
  useSubmitOrganizationDraft,
} from '@/features/organizations/hooks'
import {
  EMPTY_ORGANIZATION_FORM,
  MAX_ORGANIZATION_DESCRIPTION_LENGTH,
  MAX_ORGANIZATION_NAME_LENGTH,
  ORGANIZATION_FORM_FIELDS,
  draftToFormValues,
  firstInvalidLinkIndex,
  formatDraftSavedAt,
  formSnapshot,
  toDraftPayload,
  toOrganizationPayload,
  validateOrganizationForm,
} from '@/features/organizations/organizationForm'
import type {
  OrganizationFormAction,
  OrganizationFormErrors,
  OrganizationFormField,
  OrganizationFormValues,
} from '@/features/organizations/organizationForm'
import {
  ORGANIZATION_FIELD_LABELS,
  REVIEW_TERM,
} from '@/features/organizations/utils'
import { switchToOrganization } from '@/features/users/profileMode'
import {
  apiErrorField,
  formatApiErrors,
  getApiErrorMessage,
  getApiErrors,
  getApiFieldErrors,
  getErrorStatus,
  hasApiError,
} from '@/lib/errors'
import { normalizePhone } from '@/lib/phone'

const FIELD_IDS: Record<
  Exclude<OrganizationFormField, 'social_links'>,
  string
> = {
  name: 'organization-name',
  city_id: 'organization-city',
  email: 'organization-email',
  phone: 'organization-phone',
  edrpou: 'organization-edrpou',
  description: 'organization-description',
  website: WEBSITE_FIELD_ID,
}

const fieldElementId = (field: OrganizationFormField, linkIndex = 0) =>
  field === 'social_links' ? socialLinkFieldId(linkIndex) : FIELD_IDS[field]

/** id чернетки з `?draft=`; щось інше — форма без чернетки */
const parseDraftId = (raw: string | null) => {
  if (raw === null || !/^\d{1,15}$/.test(raw)) return null
  const id = Number(raw)
  return id > 0 ? id : null
}

/**
 * Перехід, після якого форма лишається тією самою: вона щойно створила чернетку (чи
 * дізналася, що її вже немає) й оновила `?draft=` в адресі. Інші переходи на цю сторінку —
 * інша чернетка чи «Створити організацію» з меню — відкривають форму заново
 */
const KEEP_FORM_STATE = { keepForm: true } as const
const keepsForm = (state: unknown) =>
  typeof state === 'object' &&
  state !== null &&
  'keepForm' in state &&
  state.keepForm === true

const Header = ({ draftName }: { draftName?: string }) => (
  <PageHeader>
    <Breadcrumbs
      items={[
        { label: 'Організації', to: '/organizations' },
        { label: draftName || 'Нова організація' },
      ]}
    />
    <h1 className="font-head text-3xl text-black sm:text-4xl">
      Створення організації
    </h1>
  </PageHeader>
)

const FormSkeleton = () => (
  <div className={pageColumnsClass} aria-busy="true">
    <div className="flex h-[640px] animate-pulse flex-col gap-4 rounded-xl border border-main-light bg-white p-6">
      <div className="h-6 w-48 rounded bg-main-light" />
      <div className="h-11 rounded-lg bg-main-faint" />
      <div className="h-11 rounded-lg bg-main-faint" />
      <div className="h-11 rounded-lg bg-main-faint" />
    </div>
    <div className="h-48 animate-pulse rounded-xl border border-main-light bg-white" />
  </div>
)

/** Чернетки нема: її подали на перевірку чи видалили (зокрема в іншій вкладці) */
const DraftNotFound = () => (
  <div className="flex max-w-xl flex-col gap-3 rounded-xl border border-main-light bg-white p-5 sm:p-6">
    <h2 className="text-lg font-bold text-black">Чернетку не знайдено</h2>
    <p className="text-sm text-muted-strong">
      Можливо, її вже подали на перевірку чи видалили. Подані заявки видно в
      профілі, у «Моїх організаціях».
    </p>
    <div className="flex flex-wrap gap-3">
      <Link
        to="/organization/create"
        className={`${formButtonClass.primary} no-underline`}
      >
        Нова заявка
      </Link>
      <Link
        to="/profile"
        className={`${formButtonClass.secondary} no-underline`}
      >
        До профілю
      </Link>
    </div>
  </div>
)

/**
 * Створення організації за макетом Figma (дві колонки: дані й «Етапи перевірки»). Заявку
 * можна надіслати одразу або зберегти чернеткою й повернутися до неї з профілю:
 * `?draft=<id>` відкриває збережену чернетку
 */
export const CreateOrganizationPage = () => {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const draftId = parseDraftId(searchParams.get('draft'))

  // Ключ форми змінюється з кожним переходом, крім тих, що зробила сама форма
  const [formKey, setFormKey] = useState(location.key)
  const [seenLocationKey, setSeenLocationKey] = useState(location.key)
  if (location.key !== seenLocationKey) {
    setSeenLocationKey(location.key)
    if (!keepsForm(location.state)) setFormKey(location.key)
  }

  const draftQuery = useOrganizationDraft(draftId)
  const draft = draftId === null ? null : draftQuery.data

  let content
  if (draft === undefined) {
    content =
      getErrorStatus(draftQuery.error) === 404 ? (
        <DraftNotFound />
      ) : draftQuery.isError ? (
        <RetryNotice
          message="Не вдалося завантажити чернетку."
          onRetry={() => void draftQuery.refetch()}
          isRetrying={draftQuery.isFetching}
        />
      ) : (
        <FormSkeleton />
      )
  } else {
    content = <OrganizationCreateForm key={formKey} initialDraft={draft} />
  }

  return (
    <div className="flex flex-col">
      <Header draftName={draft?.name} />
      <div className={`${pageContainerClass} py-5 sm:py-6`}>{content}</div>
    </div>
  )
}

/** Чернетки, до яких можна повернутися замість нової заявки */
const ExistingDraftsNotice = ({ drafts }: { drafts: OrganizationDraft[] }) => {
  const shown = drafts.slice(0, 3)
  return (
    <section
      aria-labelledby="existing-drafts-title"
      className="flex flex-col gap-2 rounded-xl border border-info bg-info-light px-4 py-3 text-sm text-black"
    >
      <h2 id="existing-drafts-title" className="text-sm font-semibold">
        {drafts.length === 1
          ? 'У вас є збережена чернетка'
          : 'У вас є збережені чернетки'}
      </h2>
      <ul className="flex flex-col gap-1.5">
        {shown.map((draft) => (
          <li key={draft.id} className="flex flex-wrap items-center gap-x-2">
            <FileText
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-cream"
            />
            <Link
              to={`/organization/create?draft=${draft.id}`}
              className="font-medium break-words text-black underline underline-offset-2 hover:text-main"
            >
              {draft.name}
            </Link>
            <span className="text-xs text-muted-cream">
              збережено {formatDraftSavedAt(draft.updated_at)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-cream">
        {drafts.length > shown.length ? (
          <>
            Усі чернетки — у{' '}
            <Link to="/profile" className="text-black underline">
              профілі
            </Link>
            . Або заповніть нову заявку нижче.
          </>
        ) : (
          `Продовжте ${drafts.length === 1 ? 'її' : 'одну з них'} або заповніть нову заявку нижче.`
        )}
      </p>
    </section>
  )
}

const initialValues = (draft: OrganizationDraft | null) =>
  draft ? draftToFormValues(draft) : EMPTY_ORGANIZATION_FORM

const OrganizationCreateForm = ({
  initialDraft,
}: {
  /** Значення беруться лише під час появи форми; далі форма сама знає свою чернетку */
  initialDraft: OrganizationDraft | null
}) => {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { cities, error: citiesError } = useCities()

  const [values, setValues] = useState(() => initialValues(initialDraft))
  const [savedDraft, setSavedDraft] = useState(initialDraft)
  // Знімок останніх збережених даних: від нього рахуються незбережені зміни
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    formSnapshot(initialValues(initialDraft)),
  )
  const draftId = savedDraft?.id ?? null
  const hasUnsavedChanges = formSnapshot(values) !== savedSnapshot

  // Помилки показуються після виходу з поля чи спроби зберегти/надіслати, а не під час
  // введення: «обов'язкове поле» — лише після спроби, і лише тієї, для якої воно потрібне
  const [touched, setTouched] = useState<ReadonlySet<OrganizationFormField>>(
    () => new Set(),
  )
  const [attempt, setAttempt] = useState<OrganizationFormAction | null>(null)
  // Що зараз виконується: від цього залежать підписи кнопок
  const [pendingAction, setPendingAction] =
    useState<OrganizationFormAction | null>(null)
  const [serverErrors, setServerErrors] = useState<OrganizationFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isLeaving, setIsLeaving] = useState(false)

  const clientErrors = validateOrganizationForm(values, attempt ?? 'format')
  const errorOf = (field: OrganizationFormField) =>
    serverErrors[field] ??
    (attempt !== null || touched.has(field) ? clientErrors[field] : undefined)
  const showLinkErrors = attempt !== null || touched.has('social_links')
  const hasVisibleErrors =
    ORGANIZATION_FORM_FIELDS.some((field) => errorOf(field)) ||
    (showLinkErrors && firstInvalidLinkIndex(values) >= 0)

  const draftsQuery = useOrganizationDrafts(draftId === null)
  const otherDrafts = draftId === null ? (draftsQuery.data?.items ?? []) : []

  const createMutation = useCreateOrganization()
  const saveMutation = useSaveOrganizationDraft()
  const forgetDraft = useForgetOrganizationDraft()

  const leaveToProfile = (message: string) => {
    setIsLeaving(true)
    showToast(message)
    void navigate('/profile', { replace: true })
  }

  const finishSubmit = (organizationId: number) => {
    // Одразу працюємо з новою організацією: її кабінет відкриється в профілі
    switchToOrganization(organizationId)
    leaveToProfile(
      `Заявку надіслано на перевірку. Перевірка триває ${REVIEW_TERM}.`,
    )
  }

  const submitMutation = useSubmitOrganizationDraft((organization) =>
    finishSubmit(organization.id),
  )
  const deleteMutation = useDeleteOrganizationDraft(() =>
    leaveToProfile('Чернетку видалено'),
  )

  const isBusy =
    isLeaving ||
    pendingAction !== null ||
    createMutation.isPending ||
    saveMutation.isPending ||
    submitMutation.isPending ||
    deleteMutation.isPending

  // Браузер попереджає, якщо закрити чи оновити сторінку з незбереженими змінами
  useEffect(() => {
    if (!hasUnsavedChanges || isLeaving) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsavedChanges, isLeaving])

  const setField = <K extends keyof OrganizationFormValues>(
    key: K,
    field: OrganizationFormField,
    value: OrganizationFormValues[K],
  ) => {
    setValues((current) => ({ ...current, [key]: value }))
    // Помилка бекенду стосувалася попереднього значення
    setServerErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const touch = (field: OrganizationFormField) =>
    setTouched((current) =>
      current.has(field) ? current : new Set(current).add(field),
    )

  /** Фокус на першому полі з помилкою: прокручує до нього й дає почути, що не так */
  const focusFirstError = (
    errors: OrganizationFormErrors,
    linkIndex: number,
  ) => {
    const field = ORGANIZATION_FORM_FIELDS.find(
      (item) => errors[item] || (item === 'social_links' && linkIndex >= 0),
    )
    if (field)
      document
        .getElementById(fieldElementId(field, Math.max(linkIndex, 0)))
        ?.focus()
  }

  /** Перевірка перед запитом; false — є помилки, фокус уже на першій */
  const checkBeforeRequest = (mode: OrganizationFormAction) => {
    setAttempt(mode)
    setFormError(null)
    const errors = validateOrganizationForm(values, mode)
    const linkIndex = firstInvalidLinkIndex(values)
    if (Object.keys(errors).length === 0 && linkIndex < 0) return true
    focusFirstError(errors, linkIndex)
    return false
  }

  /**
   * Помилки бекенду: поля — під полями, решта — над кнопками. Чернетку подали чи видалили
   * в іншій вкладці — форма лишає введене й далі працює як нова заявка
   */
  const showApiError = (err: unknown, fallback: string) => {
    if (hasApiError(err, 'organization_draft_not_found') && draftId !== null) {
      setSavedDraft(null)
      setSavedSnapshot(formSnapshot(EMPTY_ORGANIZATION_FORM))
      void navigate({ search: '' }, { replace: true, state: KEEP_FORM_STATE })
      forgetDraft(draftId)
      setFormError(
        'Цієї чернетки вже немає: її подали на перевірку чи видалили, можливо, в іншій вкладці. Введене лишилося у формі: його можна зберегти як нову чернетку чи надіслати.',
      )
      return
    }
    const fieldErrors = getApiFieldErrors(err)
    const known: OrganizationFormErrors = {}
    for (const field of ORGANIZATION_FORM_FIELDS) {
      const text = fieldErrors[field]
      if (text) known[field] = text
    }
    setServerErrors(known)
    const rest = getApiErrors(err).filter((item) => {
      const field = apiErrorField(item)
      return field === undefined || !Object.hasOwn(known, field)
    })
    const options = { fields: ORGANIZATION_FIELD_LABELS }
    const hasFieldErrors = Object.keys(known).length > 0
    setFormError(
      formatApiErrors(rest, options) ??
        (hasFieldErrors ? null : getApiErrorMessage(err, fallback, options)),
    )
    if (hasFieldErrors) focusFirstError(known, -1)
  }

  /** Зберігає поточні дані в чернетку (нову чи наявну) й запам'ятовує збережене */
  const saveDraft = async () => {
    const sent = values
    const saved = await saveMutation.mutateAsync({
      draftId,
      payload: toDraftPayload(sent),
    })
    setSavedDraft(saved)
    setSavedSnapshot(formSnapshot(sent))
    if (draftId === null) {
      // Після оновлення сторінки відкриється ця сама чернетка
      void navigate(
        { search: `?draft=${saved.id}` },
        { replace: true, state: KEEP_FORM_STATE },
      )
    }
  }

  const handleSaveDraft = async () => {
    if (isBusy) return
    if (draftId !== null && !hasUnsavedChanges) {
      showToast('Чернетку вже збережено')
      return
    }
    if (!checkBeforeRequest('draft')) return
    setPendingAction('draft')
    try {
      await saveDraft()
      setAttempt(null)
      setTouched(new Set())
      setServerErrors({})
      showToast('Чернетку збережено')
    } catch (err) {
      showApiError(
        err,
        'Не вдалося зберегти чернетку. Перевірте з’єднання та спробуйте ще раз.',
      )
    } finally {
      setPendingAction(null)
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (isBusy || !checkBeforeRequest('submit')) return
    setPendingAction('submit')
    try {
      if (draftId === null) {
        const created = await createMutation.mutateAsync(
          toOrganizationPayload(values),
        )
        finishSubmit(created.id)
      } else {
        // Подача перевіряє збережене, тож спершу зберігаємо те, що у формі
        if (hasUnsavedChanges) await saveDraft()
        await submitMutation.mutateAsync(draftId)
      }
    } catch (err) {
      showApiError(
        err,
        'Не вдалося надіслати заявку. Перевірте з’єднання та спробуйте ще раз.',
      )
    } finally {
      setPendingAction(null)
    }
  }

  const handleDelete = () => {
    if (draftId === null) return
    deleteMutation.mutate(draftId, {
      onError: (err) => {
        setConfirmDelete(false)
        showApiError(
          err,
          'Не вдалося видалити чернетку. Перевірте з’єднання та спробуйте ще раз.',
        )
      },
    })
  }

  const nameError = errorOf('name')
  const cityError = errorOf('city_id')
  const emailError = errorOf('email')
  const phoneError = errorOf('phone')
  const edrpouError = errorOf('edrpou')
  const descriptionError = errorOf('description')
  const edrpouHint =
    'Якщо маєте код, вкажіть його. Поле можна залишити порожнім.'

  return (
    <>
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
        className={pageColumnsClass}
      >
        <div className="flex min-w-0 flex-col gap-5">
          {otherDrafts.length > 0 && (
            <ExistingDraftsNotice drafts={otherDrafts} />
          )}

          <section
            aria-labelledby="organization-data-title"
            className="flex flex-col gap-5 rounded-xl border border-main-light bg-white p-5 sm:p-6"
          >
            <div className="flex flex-col gap-1">
              <h2
                id="organization-data-title"
                className="text-xl font-bold text-black"
              >
                Дані організації
              </h2>
              <p className="text-sm text-muted-strong">
                Заповніть дані, щоб команда «ДійТут» могла перевірити вашу
                організацію.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id={FIELD_IDS.name}
                label="Назва організації"
                error={nameError}
              >
                <input
                  id={FIELD_IDS.name}
                  type="text"
                  value={values.name}
                  onChange={(e) => setField('name', 'name', e.target.value)}
                  onBlur={() => touch('name')}
                  placeholder="Наприклад: БО «Дій Разом»"
                  maxLength={MAX_ORGANIZATION_NAME_LENGTH}
                  autoComplete="organization"
                  aria-invalid={Boolean(nameError) || undefined}
                  aria-describedby={fieldDescribedBy(FIELD_IDS.name, {
                    error: nameError,
                  })}
                  className={formInputClass(Boolean(nameError))}
                />
              </FormField>

              <FormField
                id={FIELD_IDS.city_id}
                label="Місто"
                error={cityError ?? citiesError}
              >
                <CityCombobox
                  id={FIELD_IDS.city_id}
                  cities={cities}
                  value={values.cityId}
                  onChange={(cityId) => setField('cityId', 'city_id', cityId)}
                  onBlur={() => touch('city_id')}
                  disabled={cities.length === 0}
                  invalid={Boolean(cityError)}
                  describedBy={fieldDescribedBy(FIELD_IDS.city_id, {
                    error: cityError ?? citiesError,
                  })}
                  inputClassName={formInputClass(Boolean(cityError))}
                />
              </FormField>

              <FormField
                id={FIELD_IDS.email}
                label="Електронна пошта організації"
                error={emailError}
              >
                <input
                  id={FIELD_IDS.email}
                  type="email"
                  inputMode="email"
                  value={values.email}
                  onChange={(e) => setField('email', 'email', e.target.value)}
                  onBlur={() => touch('email')}
                  placeholder="organisation@example.com"
                  maxLength={254}
                  aria-invalid={Boolean(emailError) || undefined}
                  aria-describedby={fieldDescribedBy(FIELD_IDS.email, {
                    error: emailError,
                  })}
                  className={formInputClass(Boolean(emailError))}
                />
              </FormField>

              <FormField
                id={FIELD_IDS.phone}
                label="Телефон"
                error={phoneError}
              >
                <input
                  id={FIELD_IDS.phone}
                  type="tel"
                  inputMode="tel"
                  value={values.phone}
                  onChange={(e) =>
                    setField('phone', 'phone', normalizePhone(e.target.value))
                  }
                  onBlur={() => touch('phone')}
                  placeholder="+380"
                  aria-invalid={Boolean(phoneError) || undefined}
                  aria-describedby={fieldDescribedBy(FIELD_IDS.phone, {
                    error: phoneError,
                  })}
                  className={formInputClass(Boolean(phoneError))}
                />
              </FormField>
            </div>

            <FormField
              id={FIELD_IDS.edrpou}
              label="Код ЄДРПОУ"
              optional
              error={edrpouError}
              hint={edrpouHint}
            >
              <input
                id={FIELD_IDS.edrpou}
                type="text"
                inputMode="numeric"
                value={values.edrpou}
                onChange={(e) =>
                  setField(
                    'edrpou',
                    'edrpou',
                    e.target.value.replace(/\D/g, '').slice(0, 8),
                  )
                }
                onBlur={() => touch('edrpou')}
                placeholder="8 цифр"
                aria-invalid={Boolean(edrpouError) || undefined}
                aria-describedby={fieldDescribedBy(FIELD_IDS.edrpou, {
                  error: edrpouError,
                  hint: edrpouHint,
                })}
                className={formInputClass(Boolean(edrpouError))}
              />
            </FormField>

            <FormField
              id={FIELD_IDS.description}
              label="Опис організації"
              error={descriptionError}
            >
              <textarea
                id={FIELD_IDS.description}
                rows={4}
                value={values.description}
                onChange={(e) =>
                  setField('description', 'description', e.target.value)
                }
                onBlur={() => touch('description')}
                placeholder="Діяльність, місія та напрямки допомоги організації…"
                maxLength={MAX_ORGANIZATION_DESCRIPTION_LENGTH}
                aria-invalid={Boolean(descriptionError) || undefined}
                aria-describedby={fieldDescribedBy(FIELD_IDS.description, {
                  error: descriptionError,
                })}
                className={formTextareaClass(Boolean(descriptionError))}
              />
            </FormField>

            <OrganizationLinksSection
              website={values.website}
              onWebsiteChange={(website) =>
                setField('website', 'website', website)
              }
              onWebsiteBlur={() => touch('website')}
              websiteError={errorOf('website')}
              links={values.socialLinks}
              onLinksChange={(links) =>
                setField('socialLinks', 'social_links', links)
              }
              onLinkBlur={() => touch('social_links')}
              showLinkErrors={showLinkErrors}
              linksError={serverErrors.social_links}
            />

            {(formError || (attempt !== null && hasVisibleErrors)) && (
              <p
                role="alert"
                className="rounded-lg border border-danger/40 bg-danger-bg/50 px-4 py-3 text-sm text-black"
              >
                {formError ??
                  (attempt === 'draft'
                    ? 'Чернетку не збережено: виправте поля з помилками.'
                    : 'Заявку не надіслано: заповніть чи виправте поля з помилками.')}
              </p>
            )}

            <div className="flex flex-col-reverse gap-3 border-t border-main-light pt-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                {draftId !== null && (
                  <button
                    type="button"
                    onClick={() => !isBusy && setConfirmDelete(true)}
                    aria-disabled={isBusy || undefined}
                    className={`${formButtonClass.danger} w-full sm:w-auto`}
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    Видалити чернетку
                  </button>
                )}
              </div>
              <div className="flex flex-col-reverse gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void handleSaveDraft()}
                  aria-disabled={isBusy || undefined}
                  className={`${formButtonClass.secondary} w-full sm:w-auto`}
                >
                  {pendingAction === 'draft'
                    ? 'Збереження…'
                    : 'Зберегти чернетку'}
                </button>
                <button
                  type="submit"
                  aria-disabled={isBusy || undefined}
                  className={`${formButtonClass.primary} w-full sm:w-auto`}
                >
                  {pendingAction === 'submit' || isLeaving
                    ? 'Надсилання…'
                    : 'Надіслати на перевірку'}
                </button>
              </div>
            </div>
          </section>
        </div>

        <ReviewStepsCard
          savedAt={savedDraft?.updated_at ?? null}
          hasUnsavedChanges={hasUnsavedChanges}
        />
      </form>

      {confirmDelete && (
        <ConfirmDialog
          title="Видалити чернетку?"
          confirmLabel="Видалити"
          pendingLabel="Видалення…"
          isPending={deleteMutation.isPending}
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        >
          Заповнені дані буде втрачено. Цю дію не можна скасувати.
        </ConfirmDialog>
      )}
    </>
  )
}

export default CreateOrganizationPage
