import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import {
  ConfirmDialog,
  pageColumnsClass,
  UnsavedChangesDialog,
} from '@/components/ui'
import type { OrganizationDraft } from '@/features/organizations/api'
import { ExistingDraftsNotice } from '@/features/organizations/components/ExistingDraftsNotice'
import { OrganizationDataSection } from '@/features/organizations/components/OrganizationDataSection'
import { formButtonClass } from '@/features/organizations/components/organizationFormStyles'
import { ReviewStepsCard } from '@/features/organizations/components/ReviewStepsCard'
import { useOrganizationCreateForm } from '@/features/organizations/useOrganizationCreateForm'

/**
 * Форма заявки на створення організації за макетом Figma: дані організації ліворуч,
 * «Етапи перевірки» праворуч. Стан і запити — у useOrganizationCreateForm
 */
export const OrganizationCreateForm = ({
  initialDraft,
  formKey,
}: {
  /** Значення беруться лише під час появи форми; далі форма сама знає свою чернетку */
  initialDraft: OrganizationDraft | null
  /** Ключ форми на сторінці: з ним форма міняє `?draft=` в адресі, лишаючись собою */
  formKey: string
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const {
    fields,
    draftId,
    savedAt,
    otherDrafts,
    pendingAction,
    isBusy,
    isLeaving,
    isDeleting,
    blocker,
    saveAsDraft,
    submit,
    deleteDraft,
  } = useOrganizationCreateForm({ initialDraft, formKey })

  return (
    <>
      <form
        noValidate
        onSubmit={(event) => void submit(event)}
        className={pageColumnsClass}
      >
        <div className="flex min-w-0 flex-col gap-5">
          {otherDrafts && otherDrafts.items.length > 0 && (
            <ExistingDraftsNotice
              drafts={otherDrafts.items}
              total={otherDrafts.total}
            />
          )}

          <OrganizationDataSection
            fields={fields}
            subtitle="Заповніть дані, щоб команда «ДійТут» могла перевірити вашу організацію."
            invalidMessage={
              fields.attempt === 'draft'
                ? 'Чернетку не збережено: виправте поля з помилками.'
                : 'Заявку не надіслано: заповніть чи виправте поля з помилками.'
            }
            startAction={
              draftId !== null && (
                <button
                  type="button"
                  onClick={() => !isBusy && setConfirmDelete(true)}
                  aria-disabled={isBusy || undefined}
                  className={`${formButtonClass.danger} w-full sm:w-auto`}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                  Видалити чернетку
                </button>
              )
            }
            actions={
              <>
                <button
                  type="button"
                  onClick={() => void saveAsDraft()}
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
              </>
            }
          />
        </div>

        <ReviewStepsCard
          stage={{
            kind: 'draft',
            savedAt,
            hasUnsavedChanges: fields.hasUnsavedChanges,
          }}
        />
      </form>

      {confirmDelete && (
        <ConfirmDialog
          title="Видалити чернетку?"
          confirmLabel="Видалити"
          pendingLabel="Видалення…"
          isPending={isDeleting}
          onConfirm={() => deleteDraft(() => setConfirmDelete(false))}
          onCancel={() => setConfirmDelete(false)}
        >
          Заповнені дані буде втрачено. Цю дію не можна скасувати.
        </ConfirmDialog>
      )}

      <UnsavedChangesDialog blocker={blocker}>
        Незбережені зміни буде втрачено. Щоб повернутися до них пізніше,
        збережіть чернетку.
      </UnsavedChangesDialog>
    </>
  )
}
