import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useBlocker, useNavigate } from 'react-router-dom'
import { useToast } from '@/components/feedback'
import { switchToOrganization } from '@/features/users/profileMode'
import {
  apiErrorField,
  formatApiErrors,
  getApiErrorMessage,
  getApiErrors,
  getApiFieldErrors,
  hasApiError,
} from '@/lib/errors'
import type { OrganizationDraft } from './api'
import { fieldElementId } from './components/organizationFormStyles'
import {
  useCreateOrganization,
  useDeleteOrganizationDraft,
  useForgetOrganizationDraft,
  useOrganizationDrafts,
  useSaveOrganizationDraft,
  useSubmitOrganizationDraft,
} from './hooks'
import {
  EMPTY_ORGANIZATION_FORM,
  ORGANIZATION_FORM_FIELDS,
  draftToFormValues,
  firstInvalidLinkIndex,
  formSnapshot,
  toDraftPayload,
  toOrganizationPayload,
  validateOrganizationForm,
} from './organizationForm'
import type {
  OrganizationFormAction,
  OrganizationFormErrors,
  OrganizationFormField,
  OrganizationFormValues,
} from './organizationForm'
import { ORGANIZATION_FIELD_LABELS, REVIEW_TERM } from './utils'

/**
 * Стан переходу, яким форма сама змінює `?draft=` в адресі (створила чернетку чи дізналася,
 * що її вже немає): сторінка лишає форму з цим ключем, а не відкриває її заново. Ключ, а не
 * просто позначка: браузер зберігає стан у записі історії, і «Назад» до цього запису з іншої
 * форми мусить відкрити форму заново
 */
export const keptFormKey = (state: unknown): string | null =>
  typeof state === 'object' &&
  state !== null &&
  'keepFormKey' in state &&
  typeof state.keepFormKey === 'string'
    ? state.keepFormKey
    : null

const initialValues = (draft: OrganizationDraft | null) =>
  draft ? draftToFormValues(draft) : EMPTY_ORGANIZATION_FORM

/**
 * Стан і дії форми створення організації: значення, помилки, збереження чернетки, подача й
 * видалення, а також попередження перед виходом з незбереженими змінами
 */
export const useOrganizationCreateForm = ({
  initialDraft,
  formKey,
}: {
  /** Значення беруться лише під час появи форми; далі форма сама знає свою чернетку */
  initialDraft: OrganizationDraft | null
  /** Ключ цієї форми на сторінці (див. keptFormKey) */
  formKey: string
}) => {
  const navigate = useNavigate()
  const { showToast } = useToast()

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
  const [isLeaving, setIsLeaving] = useState(false)
  // Те саме, що isLeaving, але видно одразу: перевірка блокування переходу викликається
  // раніше, ніж React оновить стан
  const leavingRef = useRef(false)

  const clientErrors = validateOrganizationForm(values, attempt ?? 'format')
  const errorOf = (field: OrganizationFormField) =>
    serverErrors[field] ??
    (attempt !== null || touched.has(field) ? clientErrors[field] : undefined)
  const showLinkErrors = attempt !== null || touched.has('social_links')
  const hasVisibleErrors =
    ORGANIZATION_FORM_FIELDS.some((field) => errorOf(field)) ||
    (showLinkErrors && firstInvalidLinkIndex(values) >= 0)

  const draftsQuery = useOrganizationDrafts(draftId === null)
  const otherDrafts =
    draftId === null && draftsQuery.data ? draftsQuery.data : null

  const createMutation = useCreateOrganization()
  const saveMutation = useSaveOrganizationDraft()
  const forgetDraft = useForgetOrganizationDraft()

  const leaveToProfile = (message: string) => {
    leavingRef.current = true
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

  // Збереження й подача ставлять pendingAction на весь час своїх запитів
  const isBusy = isLeaving || pendingAction !== null || deleteMutation.isPending

  // Перехід усередині сайту (посилання, меню, «Назад») з незбереженими змінами форма
  // спершу підтверджує. Зміна лише `?draft=` — це та сама сторінка, її не блокуємо
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !leavingRef.current &&
      hasUnsavedChanges &&
      currentLocation.pathname !== nextLocation.pathname,
  )

  // Закрити чи оновити сторінку з незбереженими змінами браузер теж не дасть без питання
  useEffect(() => {
    if (!hasUnsavedChanges || isLeaving) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      // Старіші браузери показують попередження лише з непорожнім returnValue
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsavedChanges, isLeaving])

  /** Змінити `?draft=` в адресі, лишивши цю саму форму */
  const replaceDraftInUrl = (id: number | null) =>
    void navigate(
      { search: id === null ? '' : `?draft=${id}` },
      { replace: true, state: { keepFormKey: formKey } },
    )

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
      replaceDraftInUrl(null)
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
    // Після оновлення сторінки відкриється ця сама чернетка
    if (draftId === null) replaceDraftInUrl(saved.id)
  }

  const saveAsDraft = async () => {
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

  const submit = async (event: FormEvent) => {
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

  /** Видалити чернетку; `onFailed` — закрити діалог підтвердження */
  const deleteDraft = (onFailed: () => void) => {
    if (draftId === null) return
    deleteMutation.mutate(draftId, {
      onError: (err) => {
        onFailed()
        showApiError(
          err,
          'Не вдалося видалити чернетку. Перевірте з’єднання та спробуйте ще раз.',
        )
      },
    })
  }

  return {
    values,
    setField,
    touch,
    errorOf,
    serverErrors,
    showLinkErrors,
    hasVisibleErrors,
    attempt,
    formError,
    draftId,
    savedAt: savedDraft?.updated_at ?? null,
    hasUnsavedChanges,
    otherDrafts,
    pendingAction,
    isBusy,
    isLeaving,
    isDeleting: deleteMutation.isPending,
    blocker,
    saveAsDraft,
    submit,
    deleteDraft,
  }
}
