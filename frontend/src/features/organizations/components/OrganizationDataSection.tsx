import type { ReactNode } from 'react'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import { useCities } from '@/features/cities/hooks'
import { FormField } from '@/features/organizations/components/OrganizationFormControls'
import { OrganizationLinksSection } from '@/features/organizations/components/OrganizationLinksSection'
import { OrgAvatarPicker } from '@/features/organizations/components/OrgAvatarPicker'
import {
  ORGANIZATION_FIELD_IDS,
  fieldDescribedBy,
  formInputClass,
  formTextareaClass,
} from '@/features/organizations/components/organizationFormStyles'
import {
  MAX_ORGANIZATION_DESCRIPTION_LENGTH,
  MAX_ORGANIZATION_NAME_LENGTH,
} from '@/features/organizations/organizationForm'
import type { OrganizationFormFields } from '@/features/organizations/useOrganizationFormFields'
import { normalizePhone } from '@/lib/phone'

const EDRPOU_HINT =
  'Якщо маєте код, вкажіть його. Поле можна залишити порожнім.'
const LOCKED_NAME_HINT =
  'Назву перевіряє адміністратор: змінити її можна лише після відхилення заявки.'
const LOCKED_EDRPOU_HINT =
  'Код перевіряє адміністратор: змінити його можна лише після відхилення заявки.'

/** Поле, яке видно, але не змінити: його можна виділити й прочитати, але не редагувати */
const lockedInputClass = `${formInputClass()} read-only:cursor-not-allowed read-only:bg-main-faint read-only:text-muted-strong`

/**
 * Картка «Дані організації» за макетом Figma: поля в дві колонки, ЄДРПОУ, опис і
 * посилання, рядок про помилки й кнопки. Спільна для створення й редагування
 */
export const OrganizationDataSection = ({
  fields,
  subtitle,
  reviewedFieldsLocked = false,
  invalidMessage,
  startAction,
  actions,
}: {
  fields: OrganizationFormFields
  subtitle: string
  /**
   * Назву й ЄДРПОУ перевіряє адміністратор: у поданої чи схваленої організації їх видно,
   * але змінити можна лише після відхилення (SCRUM-166)
   */
  reviewedFieldsLocked?: boolean
  /** Текст над кнопками, якщо спроба не вдалася через поля з помилками */
  invalidMessage: string
  /** Кнопка ліворуч унизу (видалення) */
  startAction?: ReactNode
  /** Кнопки праворуч унизу */
  actions: ReactNode
}) => {
  const { cities, error: citiesError } = useCities()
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
  } = fields

  const nameError = errorOf('name')
  const cityError = errorOf('city_id')
  const emailError = errorOf('email')
  const phoneError = errorOf('phone')
  const edrpouError = errorOf('edrpou')
  const descriptionError = errorOf('description')
  const nameHint = reviewedFieldsLocked ? LOCKED_NAME_HINT : undefined
  const edrpouHint = reviewedFieldsLocked ? LOCKED_EDRPOU_HINT : EDRPOU_HINT

  return (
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
        <p className="text-sm text-muted-strong">{subtitle}</p>
      </div>

      {/* Аватарку адміністратор не перевіряє: її змінюють у будь-якому статусі */}
      <OrgAvatarPicker
        id={ORGANIZATION_FIELD_IDS.avatar}
        value={values.avatar}
        onChange={(avatar) => setField('avatar', 'avatar', avatar)}
        error={errorOf('avatar')}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id={ORGANIZATION_FIELD_IDS.name}
          label="Назва організації"
          error={nameError}
          hint={nameHint}
        >
          {reviewedFieldsLocked ? (
            <input
              id={ORGANIZATION_FIELD_IDS.name}
              type="text"
              value={values.name}
              readOnly
              aria-describedby={fieldDescribedBy(ORGANIZATION_FIELD_IDS.name, {
                error: nameError,
                hint: nameHint,
              })}
              className={lockedInputClass}
            />
          ) : (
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
              aria-describedby={fieldDescribedBy(ORGANIZATION_FIELD_IDS.name, {
                error: nameError,
              })}
              className={formInputClass(Boolean(nameError))}
            />
          )}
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
            describedBy={fieldDescribedBy(ORGANIZATION_FIELD_IDS.city_id, {
              error: cityError ?? citiesError,
            })}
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
            aria-describedby={fieldDescribedBy(ORGANIZATION_FIELD_IDS.email, {
              error: emailError,
            })}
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
            aria-describedby={fieldDescribedBy(ORGANIZATION_FIELD_IDS.phone, {
              error: phoneError,
            })}
            className={formInputClass(Boolean(phoneError))}
          />
        </FormField>
      </div>

      <FormField
        id={ORGANIZATION_FIELD_IDS.edrpou}
        label="Код ЄДРПОУ"
        optional={!reviewedFieldsLocked}
        error={edrpouError}
        hint={edrpouHint}
      >
        {reviewedFieldsLocked ? (
          <input
            id={ORGANIZATION_FIELD_IDS.edrpou}
            type="text"
            value={values.edrpou || 'Не вказано'}
            readOnly
            aria-describedby={fieldDescribedBy(ORGANIZATION_FIELD_IDS.edrpou, {
              error: edrpouError,
              hint: edrpouHint,
            })}
            className={lockedInputClass}
          />
        ) : (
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
            aria-describedby={fieldDescribedBy(ORGANIZATION_FIELD_IDS.edrpou, {
              error: edrpouError,
              hint: edrpouHint,
            })}
            className={formInputClass(Boolean(edrpouError))}
          />
        )}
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
            { error: descriptionError },
          )}
          className={formTextareaClass(Boolean(descriptionError))}
        />
      </FormField>

      <OrganizationLinksSection
        website={values.website}
        onWebsiteChange={(website) => setField('website', 'website', website)}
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
          {formError ?? invalidMessage}
        </p>
      )}

      <div className="flex flex-col-reverse gap-3 border-t border-main-light pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div>{startAction}</div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">{actions}</div>
      </div>
    </section>
  )
}
