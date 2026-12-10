import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '@/components/feedback'
import { switchToOrganization } from '@/features/users/profileMode'
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard'
import { hasApiError } from '@/lib/errors'
import type { OrganizationDraft } from './api'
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
  draftToFormValues,
  toDraftPayload,
  toOrganizationPayload,
} from './organizationForm'
import type { OrganizationFormAction } from './organizationForm'
import { useOrganizationFormFields } from './useOrganizationFormFields'
import { REVIEW_TERM } from './utils'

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

/**
 * Стан і дії форми створення організації: поля (useOrganizationFormFields), збереження
 * чернетки, подача й видалення, а також попередження перед виходом з незбереженими змінами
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

  const fields = useOrganizationFormFields(
    initialDraft ? draftToFormValues(initialDraft) : EMPTY_ORGANIZATION_FORM,
  )
  const { values, hasUnsavedChanges, checkBeforeRequest, setFormError } = fields
  const [savedDraft, setSavedDraft] = useState(initialDraft)
  const draftId = savedDraft?.id ?? null
  // Що зараз виконується: від цього залежать підписи кнопок
  const [pendingAction, setPendingAction] =
    useState<OrganizationFormAction | null>(null)

  const draftsQuery = useOrganizationDrafts(draftId === null)
  const otherDrafts =
    draftId === null && draftsQuery.data ? draftsQuery.data : null

  const createMutation = useCreateOrganization()
  const saveMutation = useSaveOrganizationDraft()
  const forgetDraft = useForgetOrganizationDraft()
  const guard = useUnsavedChangesGuard(hasUnsavedChanges)

  const leaveToProfile = (message: string) => {
    guard.leave()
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
  const isBusy =
    guard.isLeaving || pendingAction !== null || deleteMutation.isPending

  /** Змінити `?draft=` в адресі, лишивши цю саму форму */
  const replaceDraftInUrl = (id: number | null) =>
    void navigate(
      { search: id === null ? '' : `?draft=${id}` },
      { replace: true, state: { keepFormKey: formKey } },
    )

  /**
   * Помилки бекенду. Чернетку подали чи видалили в іншій вкладці — форма лишає введене й
   * далі працює як нова заявка
   */
  const showApiError = (err: unknown, fallback: string) => {
    if (hasApiError(err, 'organization_draft_not_found') && draftId !== null) {
      setSavedDraft(null)
      fields.markSaved(EMPTY_ORGANIZATION_FORM)
      replaceDraftInUrl(null)
      forgetDraft(draftId)
      setFormError(
        'Цієї чернетки вже немає: її подали на перевірку чи видалили, можливо, в іншій вкладці. Введене лишилося у формі: його можна зберегти як нову чернетку чи надіслати.',
      )
      return
    }
    fields.showApiError(err, fallback)
  }

  /** Зберігає поточні дані в чернетку (нову чи наявну) й запам'ятовує збережене */
  const saveDraft = async () => {
    const sent = values
    const saved = await saveMutation.mutateAsync({
      draftId,
      payload: toDraftPayload(sent),
    })
    setSavedDraft(saved)
    fields.markSaved(sent)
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
      fields.clearChecks()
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
    fields,
    draftId,
    savedAt: savedDraft?.updated_at ?? null,
    otherDrafts,
    pendingAction,
    isBusy,
    isLeaving: guard.isLeaving,
    isDeleting: deleteMutation.isPending,
    blocker: guard.blocker,
    saveAsDraft,
    submit,
    deleteDraft,
  }
}
