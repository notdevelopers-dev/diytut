import { useState } from 'react'
import {
  apiErrorField,
  formatApiErrors,
  getApiErrorMessage,
  getApiErrors,
  getApiFieldErrors,
} from '@/lib/errors'
import type { ApiErrorOptions } from '@/lib/errors'
import { fieldElementId } from './components/organizationFormStyles'
import {
  ORGANIZATION_FORM_FIELDS,
  firstInvalidLinkIndex,
  formSnapshot,
  validateOrganizationForm,
} from './organizationForm'
import type {
  OrganizationFormErrors,
  OrganizationFormField,
  OrganizationFormValues,
  OrganizationValidationMode,
} from './organizationForm'
import { ORGANIZATION_FIELD_LABELS } from './utils'

/**
 * Поля форми організації, спільні для створення й редагування: значення, незбережені зміни
 * й помилки. Помилки показуються після виходу з поля чи спроби зберегти, а не під час
 * введення: «обов'язкове поле» — лише після спроби, і лише тієї, для якої воно потрібне
 */
export const useOrganizationFormFields = (
  initialValues: OrganizationFormValues,
) => {
  const [values, setValues] = useState(initialValues)
  // Знімок останніх збережених даних: від нього рахуються незбережені зміни
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    formSnapshot(initialValues),
  )
  const hasUnsavedChanges = formSnapshot(values) !== savedSnapshot

  const [touched, setTouched] = useState<ReadonlySet<OrganizationFormField>>(
    () => new Set(),
  )
  const [attempt, setAttempt] = useState<OrganizationValidationMode | null>(
    null,
  )
  const [serverErrors, setServerErrors] = useState<OrganizationFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  const clientErrors = validateOrganizationForm(values, attempt ?? 'format')
  const errorOf = (field: OrganizationFormField) =>
    serverErrors[field] ??
    (attempt !== null || touched.has(field) ? clientErrors[field] : undefined)
  const showLinkErrors = attempt !== null || touched.has('social_links')
  const hasVisibleErrors =
    ORGANIZATION_FORM_FIELDS.some((field) => errorOf(field)) ||
    (showLinkErrors && firstInvalidLinkIndex(values) >= 0)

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
  const checkBeforeRequest = (mode: OrganizationValidationMode) => {
    setAttempt(mode)
    setFormError(null)
    const errors = validateOrganizationForm(values, mode)
    const linkIndex = firstInvalidLinkIndex(values)
    if (Object.keys(errors).length === 0 && linkIndex < 0) return true
    focusFirstError(errors, linkIndex)
    return false
  }

  /** Помилки бекенду: поля — під полями, решта — над кнопками */
  const showApiError = (
    err: unknown,
    fallback: string,
    messages?: ApiErrorOptions['messages'],
  ) => {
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
    const options = { fields: ORGANIZATION_FIELD_LABELS, messages }
    const hasFieldErrors = Object.keys(known).length > 0
    setFormError(
      formatApiErrors(rest, options) ??
        (hasFieldErrors ? null : getApiErrorMessage(err, fallback, options)),
    )
    if (hasFieldErrors) focusFirstError(known, -1)
  }

  /** Від цих даних далі рахуються незбережені зміни */
  const markSaved = (saved: OrganizationFormValues) =>
    setSavedSnapshot(formSnapshot(saved))

  /** Після вдалого збереження: помилки минулої спроби більше не показуються */
  const clearChecks = () => {
    setAttempt(null)
    setTouched(new Set())
    setServerErrors({})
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
    setFormError,
    hasUnsavedChanges,
    checkBeforeRequest,
    showApiError,
    markSaved,
    clearChecks,
  }
}

export type OrganizationFormFields = ReturnType<
  typeof useOrganizationFormFields
>
