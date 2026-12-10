import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { ConfirmDialog, pageColumnsClass } from '@/components/ui'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import { useCities } from '@/features/cities/hooks'
import type { OrganizationDraft } from '@/features/organizations/api'
import { ExistingDraftsNotice } from '@/features/organizations/components/ExistingDraftsNotice'
import { FormField } from '@/features/organizations/components/OrganizationFormControls'
import { OrganizationLinksSection } from '@/features/organizations/components/OrganizationLinksSection'
import {
  ORGANIZATION_FIELD_IDS,
  fieldDescribedBy,
  formButtonClass,
  formInputClass,
  formTextareaClass,
} from '@/features/organizations/components/organizationFormStyles'
import { ReviewStepsCard } from '@/features/organizations/components/ReviewStepsCard'
import {
  MAX_ORGANIZATION_DESCRIPTION_LENGTH,
  MAX_ORGANIZATION_NAME_LENGTH,
} from '@/features/organizations/organizationForm'
import { useOrganizationCreateForm } from '@/features/organizations/useOrganizationCreateForm'
import { normalizePhone } from '@/lib/phone'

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
  const { cities, error: citiesError } = useCities()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const {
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
    savedAt,
    hasUnsavedChanges,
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
                id={ORGANIZATION_FIELD_IDS.name}
                label="Назва організації"
                error={nameError}
              >
                <input
                  id={ORGANIZATION_FIELD_IDS.name}
                  type="text"
                  value={values.name}
                  onChange={(e) => setField('name', 'name', e.target.value)}
                  onBlur={() => touch('name')}
                  placeholder="Наприклад: БО «Дій Разом»"
                  maxLength={MAX_ORGANIZATION_NAME_LENGTH}
                  autoComplete="organization"
                  aria-invalid={Boolean(nameError) || undefined}
                  aria-describedby={fieldDescribedBy(
                    ORGANIZATION_FIELD_IDS.name,
                    {
                      error: nameError,
                    },
                  )}
                  className={formInputClass(Boolean(nameError))}
                />
              </FormField>

              <FormField
                id={ORGANIZATION_FIELD_IDS.city_id}
                label="Місто"
                error={cityError ?? citiesError}
              >
                <CityCombobox
                  id={ORGANIZATION_FIELD_IDS.city_id}
                  cities={cities}
                  value={values.cityId}
                  onChange={(cityId) => setField('cityId', 'city_id', cityId)}
                  onBlur={() => touch('city_id')}
                  disabled={cities.length === 0}
                  invalid={Boolean(cityError)}
                  describedBy={fieldDescribedBy(
                    ORGANIZATION_FIELD_IDS.city_id,
                    {
                      error: cityError ?? citiesError,
                    },
                  )}
                  inputClassName={formInputClass(Boolean(cityError))}
                />
              </FormField>

              <FormField
                id={ORGANIZATION_FIELD_IDS.email}
                label="Електронна пошта організації"
                error={emailError}
              >
                <input
                  id={ORGANIZATION_FIELD_IDS.email}
                  type="email"
                  inputMode="email"
                  value={values.email}
                  onChange={(e) => setField('email', 'email', e.target.value)}
                  onBlur={() => touch('email')}
                  placeholder="organisation@example.com"
                  maxLength={254}
                  aria-invalid={Boolean(emailError) || undefined}
                  aria-describedby={fieldDescribedBy(
                    ORGANIZATION_FIELD_IDS.email,
                    {
                      error: emailError,
                    },
                  )}
                  className={formInputClass(Boolean(emailError))}
                />
              </FormField>

              <FormField
                id={ORGANIZATION_FIELD_IDS.phone}
                label="Телефон"
                error={phoneError}
              >
                <input
                  id={ORGANIZATION_FIELD_IDS.phone}
                  type="tel"
                  inputMode="tel"
                  value={values.phone}
                  onChange={(e) =>
                    setField('phone', 'phone', normalizePhone(e.target.value))
                  }
                  onBlur={() => touch('phone')}
                  placeholder="+380"
                  aria-invalid={Boolean(phoneError) || undefined}
                  aria-describedby={fieldDescribedBy(
                    ORGANIZATION_FIELD_IDS.phone,
                    {
                      error: phoneError,
                    },
                  )}
                  className={formInputClass(Boolean(phoneError))}
                />
              </FormField>
            </div>

            <FormField
              id={ORGANIZATION_FIELD_IDS.edrpou}
              label="Код ЄДРПОУ"
              optional
              error={edrpouError}
              hint={edrpouHint}
            >
              <input
                id={ORGANIZATION_FIELD_IDS.edrpou}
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
                aria-describedby={fieldDescribedBy(
                  ORGANIZATION_FIELD_IDS.edrpou,
                  {
                    error: edrpouError,
                    hint: edrpouHint,
                  },
                )}
                className={formInputClass(Boolean(edrpouError))}
              />
            </FormField>

            <FormField
              id={ORGANIZATION_FIELD_IDS.description}
              label="Опис організації"
              error={descriptionError}
            >
              <textarea
                id={ORGANIZATION_FIELD_IDS.description}
                rows={4}
                value={values.description}
                onChange={(e) =>
                  setField('description', 'description', e.target.value)
                }
                onBlur={() => touch('description')}
                placeholder="Діяльність, місія та напрямки допомоги організації…"
                maxLength={MAX_ORGANIZATION_DESCRIPTION_LENGTH}
                aria-invalid={Boolean(descriptionError) || undefined}
                aria-describedby={fieldDescribedBy(
                  ORGANIZATION_FIELD_IDS.description,
                  {
                    error: descriptionError,
                  },
                )}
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
              </div>
            </div>
          </section>
        </div>

        <ReviewStepsCard
          savedAt={savedAt}
          hasUnsavedChanges={hasUnsavedChanges}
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

      {blocker.state === 'blocked' && (
        <ConfirmDialog
          title="Піти без збереження?"
          confirmLabel="Піти"
          cancelLabel="Залишитися"
          onConfirm={() => blocker.proceed()}
          onCancel={() => blocker.reset()}
        >
          Незбережені зміни буде втрачено. Щоб повернутися до них пізніше,
          збережіть чернетку.
        </ConfirmDialog>
      )}
    </>
  )
}
