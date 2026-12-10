import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '@/components/feedback'
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard'
import type { MyOrganization } from './api'
import {
  useDeleteOrganization,
  useResubmitOrganization,
  useUpdateOrganization,
} from './hooks'
import {
  organizationToFormValues,
  toOrganizationUpdatePayload,
} from './organizationForm'
import { useOrganizationFormFields } from './useOrganizationFormFields'
import { REVIEW_TERM } from './utils'

/** Що зараз виконується: від цього залежать підписи кнопок */
type EditAction = 'save' | 'resubmit'

/**
 * Стан і дії форми редагування організації. Сайт, соцмережі й контакти змінюються в будь-
 * якому статусі, а назву й ЄДРПОУ перевіряє адміністратор, тож їх можна виправити лише
 * після відхилення (SCRUM-166). Відхилену організацію власник одразу подає знову: PATCH,
 * потім POST /organizations/{id}/resubmit, — або видаляє (issue #130)
 */
export const useOrganizationEditForm = ({
  organization,
  onExit,
}: {
  /** Дані беруться лише під час появи форми */
  organization: MyOrganization
  /** Форма йде зі сторінки після видалення: сторінці вже не треба нікуди перенаправляти */
  onExit: () => void
}) => {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const fields = useOrganizationFormFields(
    organizationToFormValues(organization),
  )
  const { values, hasUnsavedChanges } = fields
  const [pendingAction, setPendingAction] = useState<EditAction | null>(null)
  const guard = useUnsavedChangesGuard(hasUnsavedChanges)

  const isRejected = organization.status === 'rejected'
  // Подати знову чи видалити може лише власник (інакше 403 not_organization_owner)
  const canResubmit = isRejected && organization.role === 'owner'

  const updateMutation = useUpdateOrganization(organization.id)
  const resubmitMutation = useResubmitOrganization()
  const deleteMutation = useDeleteOrganization(() => {
    onExit()
    guard.leave()
    showToast(`Організацію «${organization.name}» видалено`)
    void navigate('/profile', { replace: true })
  })

  const isBusy =
    guard.isLeaving || pendingAction !== null || deleteMutation.isPending

  const save = async (action: EditAction) => {
    if (isBusy) return
    if (action === 'save' && !hasUnsavedChanges) {
      showToast('Змін немає: дані вже збережено')
      return
    }
    if (!fields.checkBeforeRequest('edit')) return
    setPendingAction(action)
    // Чи пройшло збереження до того, як упала повторна подача
    let isSaved = false
    try {
      if (hasUnsavedChanges) {
        // useUpdateOrganization сам оновлює /auth/me і дані організацій
        await updateMutation.mutateAsync(
          toOrganizationUpdatePayload(values, isRejected),
        )
        fields.markSaved(values)
      }
      isSaved = true
      if (action === 'resubmit')
        await resubmitMutation.mutateAsync(organization.id)
      guard.leave()
      showToast(
        action === 'resubmit'
          ? `Заявку подано повторно. Перевірка триває ${REVIEW_TERM}.`
          : 'Зміни збережено',
      )
      void navigate(
        action === 'resubmit' ? '/organization/dashboard' : '/profile',
      )
    } catch (err) {
      // Після успіху pendingAction лишається до переходу: кнопка так і каже «Збереження…»
      setPendingAction(null)
      fields.showApiError(
        err,
        isSaved
          ? 'Дані збережено, але подати заявку не вдалося. Спробуйте ще раз.'
          : 'Не вдалося зберегти зміни. Перевірте з’єднання та спробуйте ще раз.',
        {
          organization_blocked:
            'Організацію заблоковано: змінювати її не можна',
        },
      )
    }
  }

  /** Видалити відхилену організацію; помилку показує діалог підтвердження */
  const deleteOrganization = (onFailed: (err: unknown) => void) =>
    deleteMutation.mutate(organization.id, { onError: onFailed })

  return {
    fields,
    isRejected,
    canResubmit,
    pendingAction,
    isBusy,
    isDeleting: deleteMutation.isPending,
    blocker: guard.blocker,
    save,
    deleteOrganization,
  }
}
