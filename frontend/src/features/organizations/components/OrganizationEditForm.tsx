import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import {
  ConfirmDialog,
  pageColumnsClass,
  UnsavedChangesDialog,
} from '@/components/ui'
import type { MyOrganization } from '@/features/organizations/api'
import { OrganizationDataSection } from '@/features/organizations/components/OrganizationDataSection'
import { formButtonClass } from '@/features/organizations/components/organizationFormStyles'
import { ReviewStepsCard } from '@/features/organizations/components/ReviewStepsCard'
import { useOrganizationEditForm } from '@/features/organizations/useOrganizationEditForm'
import { REVIEW_TERM, SUPPORT_EMAIL } from '@/features/organizations/utils'
import { getApiErrorMessage } from '@/lib/errors'

const noticeClass =
  'flex flex-col gap-1.5 rounded-xl border px-4 py-3 text-sm text-black'

/** Заявка ще на перевірці: назву й ЄДРПОУ не змінити, а посилання допоможуть перевірці */
const PendingNotice = () => (
  <section
    data-testid="organization-pending"
    aria-labelledby="organization-pending-title"
    className={`${noticeClass} border-info bg-info-light`}
  >
    <h2 id="organization-pending-title" className="text-sm font-semibold">
      Заявка на перевірці
    </h2>
    <p className="text-xs text-muted-cream">
      Адміністратор перевіряє організацію {REVIEW_TERM}. Сайт і соцмережі можна
      додати й зараз: вони допоможуть перевірці.
    </p>
  </section>
)

/** Заявку відхилено: причина, що робити далі й кого питати */
const RejectedNotice = ({
  reason,
  canResubmit,
}: {
  reason: string | null
  canResubmit: boolean
}) => (
  <section
    data-testid="organization-rejected"
    aria-labelledby="organization-rejected-title"
    className={`${noticeClass} border-danger/40 bg-danger-bg/50`}
  >
    <h2
      id="organization-rejected-title"
      className="text-sm font-semibold text-danger-strong"
    >
      Заявку відхилено
    </h2>
    {reason && (
      <p className="whitespace-pre-line">
        <span className="font-medium">Причина:</span> {reason}
      </p>
    )}
    <p className="text-xs">
      Виправте дані, зокрема назву чи код ЄДРПОУ, і подайте заявку знову:
      повторна перевірка триває {REVIEW_TERM}. Питання щодо перевірки —{' '}
      <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
        {SUPPORT_EMAIL}
      </a>
      .
    </p>
    {!canResubmit && (
      <p className="text-xs text-muted-strong">
        Подати заявку знову чи видалити організацію може лише її власник.
      </p>
    )}
  </section>
)

const SUBTITLES: Record<string, string> = {
  pending:
    'Адміністратор перевіряє ці дані. Контакти й посилання можна змінити.',
  rejected: 'Виправте дані й подайте заявку знову.',
}

/**
 * Редагування організації в тому самому вигляді, що й створення (макет Figma для створення;
 * окремого макета редагування немає): дані ліворуч, етапи перевірки праворуч
 */
export const OrganizationEditForm = ({
  organization,
  onExit,
}: {
  organization: MyOrganization
  onExit: () => void
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const {
    fields,
    isRejected,
    canResubmit,
    pendingAction,
    isBusy,
    isDeleting,
    blocker,
    save,
    deleteOrganization,
  } = useOrganizationEditForm({ organization, onExit })

  const status = organization.status
  const stage =
    status === 'pending' || status === 'rejected' ? status : 'approved'

  const closeDeleteDialog = () => {
    setConfirmDelete(false)
    setDeleteError(null)
  }

  return (
    <>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save(canResubmit ? 'resubmit' : 'save')
        }}
        className={pageColumnsClass}
      >
        <div className="flex min-w-0 flex-col gap-5">
          {status === 'pending' && <PendingNotice />}
          {isRejected && (
            <RejectedNotice
              reason={organization.rejection_reason}
              canResubmit={canResubmit}
            />
          )}

          <OrganizationDataSection
            fields={fields}
            subtitle={
              SUBTITLES[status] ??
              'Ці дані видно на публічній сторінці організації.'
            }
            reviewedFieldsLocked={!isRejected}
            invalidMessage="Зміни не збережено: заповніть чи виправте поля з помилками."
            startAction={
              canResubmit && (
                <button
                  type="button"
                  data-testid="organization-delete"
                  onClick={() => !isBusy && setConfirmDelete(true)}
                  aria-disabled={isBusy || undefined}
                  className={`${formButtonClass.danger} w-full sm:w-auto`}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                  Видалити організацію
                </button>
              )
            }
            actions={
              canResubmit ? (
                <>
                  <button
                    type="button"
                    onClick={() => void save('save')}
                    aria-disabled={isBusy || undefined}
                    className={`${formButtonClass.secondary} w-full sm:w-auto`}
                  >
                    {pendingAction === 'save' ? 'Збереження…' : 'Лише зберегти'}
                  </button>
                  <button
                    type="submit"
                    aria-disabled={isBusy || undefined}
                    className={`${formButtonClass.primary} w-full sm:w-auto`}
                  >
                    {pendingAction === 'resubmit'
                      ? 'Надсилання…'
                      : 'Зберегти й подати знову'}
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  aria-disabled={isBusy || undefined}
                  className={`${formButtonClass.primary} w-full sm:w-auto`}
                >
                  {pendingAction === 'save' ? 'Збереження…' : 'Зберегти зміни'}
                </button>
              )
            }
          />
        </div>

        <ReviewStepsCard stage={{ kind: stage }} />
      </form>

      {confirmDelete && (
        <ConfirmDialog
          title="Видалити організацію?"
          confirmLabel="Видалити"
          pendingLabel="Видалення…"
          isPending={isDeleting}
          onConfirm={() => {
            setDeleteError(null)
            deleteOrganization((err) =>
              setDeleteError(
                getApiErrorMessage(
                  err,
                  'Не вдалося видалити організацію. Спробуйте ще раз.',
                ),
              ),
            )
          }}
          onCancel={closeDeleteDialog}
        >
          Організацію «{organization.name}» буде видалено назавжди разом із
          чернетками проєктів. Скасувати це не можна.
          {deleteError && (
            <p role="alert" className="mt-2 text-danger-strong">
              {deleteError}
            </p>
          )}
        </ConfirmDialog>
      )}

      <UnsavedChangesDialog blocker={blocker} />
    </>
  )
}
