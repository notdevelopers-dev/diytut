import { X } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import type { FormEvent, ChangeEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '@/components/feedback'
import { ConfirmDialog } from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import {
  apiErrorField,
  formatApiErrors,
  getApiErrorMessage,
  getApiErrors,
  getApiFieldErrors,
  getErrorStatus,
} from '@/lib/errors'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import {
  FieldError,
  FieldLabel,
  RequiredMark,
} from '@/components/ui/Typography'
import { inputClass, textareaClass } from '@/components/ui/formStyles'
import { useCities } from '@/features/cities/hooks'
import { OrganizationLinksFields } from '@/features/organizations/components/OrganizationLinksFields'
import { OrgAvatarPicker } from '@/features/organizations/components/OrgAvatarPicker'
import { cleanLinks, hasLinkErrors } from '@/features/organizations/links'
import {
  useDeleteOrganization,
  useMyOrganization,
  useResubmitOrganization,
  useUpdateOrganization,
} from '@/features/organizations/hooks'
import {
  canEditOrganization,
  ORGANIZATION_FIELD_LABELS,
  REVIEW_TERM,
  SUPPORT_EMAIL,
} from '@/features/organizations/utils'
import {
  useActiveOrganization,
  useOrganizationFromUrl,
} from '@/features/users/profileMode'
import { PHONE_PREFIX, isValidPhone, normalizePhone } from '@/lib/phone'
import type { OrgAvatar } from '@/types/organization'

/** Поля, помилки яких показуються під ними, а не в плашці над формою */
const FIELDS_WITH_ERRORS = [
  'name',
  'edrpou',
  'phone',
  'website',
  'social_links',
] as const
type FieldWithError = (typeof FIELDS_WITH_ERRORS)[number]

const lockedInputClass =
  'h-9 w-full rounded-[5px] bg-main-light/60 px-3 text-xs text-gray-700 outline outline-1 outline-offset-[-1px] outline-sky-200 cursor-not-allowed'

/**
 * Редагування організації. Сайт, соцмережі й аватарка змінюються в будь-якому статусі, а назву й
 * ЄДРПОУ перевіряє адміністратор, тож їх можна виправити лише після відхилення (SCRUM-166).
 * Відхилена організація бачить причину й контакт підтримки, а власник одразу подає заявку
 * знову: PATCH, потім POST /organizations/{id}/resubmit. Непотрібну відхилену організацію
 * власник може видалити (issue #130).
 */
export const EditOrganizationPage = () => {
  const navigate = useNavigate()
  const { user, isLoading: isAuthLoading } = useAuth()
  // Редагуємо активну організацію (або названу в посиланні сповіщення)
  useOrganizationFromUrl()
  const { organization, isLoading: isOrgsLoading } = useActiveOrganization()
  const isLoading = isAuthLoading || isOrgsLoading
  const updateMutation = useUpdateOrganization(organization?.id)
  const resubmitMutation = useResubmitOrganization()
  const { cities, error: citiesError } = useCities()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState(PHONE_PREFIX)
  const [cityId, setCityId] = useState<number | ''>('')
  const [edrpou, setEdrpou] = useState('')
  const [description, setDescription] = useState('')
  const [website, setWebsite] = useState('')
  const [socialLinks, setSocialLinks] = useState<string[]>([])
  const [avatar, setAvatar] = useState<OrgAvatar>('truck')
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<FieldWithError, string>>
  >({})
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  // Поки дані організації не завантажені, зберігати не можна: інакше PATCH затре їх порожніми
  const [isOrgLoaded, setIsOrgLoaded] = useState(false)

  const { showToast } = useToast()
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteMutation = useDeleteOrganization(() => {
    showToast(
      organization
        ? `Організацію «${organization.name}» видалено`
        : 'Організацію видалено',
    )
    void navigate('/profile', { replace: true })
  })
  // Після видалення сторінка ще мить змонтована (перехід у профіль іде як transition), а
  // оновлені дані вже без організації: її перенаправлення на створення тоді не потрібні.
  // Мутація лишається pending, поки оновлюються дані, а потім стає success
  const isDeleting = deleteMutation.isPending || deleteMutation.isSuccess

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  // Без організації — на створення; без права редагування (учасник, заблокована) — у профіль
  useEffect(() => {
    if (isLoading || !user || isDeleting) return
    if (!organization) {
      void navigate('/organization/create', { replace: true })
    } else if (!canEditOrganization(organization)) {
      void navigate('/profile', { replace: true })
    }
  }, [user, organization, isLoading, isDeleting, navigate])

  // Поточні дані організації з бекенду
  const {
    data: orgData,
    isError: isOrgError,
    error: orgError,
  } = useMyOrganization(Boolean(organization), organization?.id)

  useEffect(() => {
    if (!orgData) return
    // Форма заповнюється один раз, коли дані організації прийшли з бекенду
    // oxlint-disable react/set-state-in-effect
    setName(orgData.name)
    setEmail(orgData.email)
    setPhone(orgData.phone)
    setCityId(orgData.city_id)
    setEdrpou(orgData.edrpou ?? '')
    setDescription(orgData.description ?? '')
    setWebsite(orgData.website ?? '')
    setSocialLinks(orgData.social_links)
    setAvatar(orgData.avatar)
    setIsOrgLoaded(true)
  }, [orgData])

  useEffect(() => {
    if (!isOrgError || isDeleting) return
    if (getErrorStatus(orgError) === 404) {
      void navigate('/organization/create', { replace: true })
    } else {
      setErrorMessage(
        'Не вдалося завантажити дані організації. Оновіть сторінку.',
      )
    }
  }, [isOrgError, orgError, isDeleting, navigate])

  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const isRejected = orgData?.status === 'rejected'
  const isPending = orgData?.status === 'pending'
  // Подати знову може лише власник (інакше 403 not_organization_owner)
  const canResubmit = isRejected && organization?.role === 'owner'
  const clearFieldError = (field: FieldWithError) =>
    setFieldErrors((current) => ({ ...current, [field]: undefined }))

  const handlePhoneChange = (e: ChangeEvent<HTMLInputElement>) => {
    const cleaned = normalizePhone(e.target.value)
    setPhone(cleaned)
    setPhoneError(
      isValidPhone(cleaned) ? null : 'Формат: +380XXXXXXXXX (9 цифр)',
    )
  }

  const handleEdrpouChange = (e: ChangeEvent<HTMLInputElement>) => {
    setEdrpou(e.target.value.replace(/\D/g, '').slice(0, 8))
    clearFieldError('edrpou')
  }
  const edrpouError =
    fieldErrors.edrpou ??
    (edrpou.length > 0 && edrpou.length !== 8
      ? 'Код ЄДРПОУ має складатись рівно з 8 цифр'
      : null)

  const save = async (shouldResubmit: boolean) => {
    setErrorMessage(null)
    setSuccessMessage(null)

    if (!isOrgLoaded || !organization) return

    if (!isValidPhone(phone)) {
      setPhoneError('Введіть коректний номер телефону')
      return
    }

    if (!cityId) {
      setErrorMessage('Оберіть місто зі списку')
      return
    }

    if (isRejected && !name.trim()) {
      setFieldErrors((current) => ({
        ...current,
        name: 'Вкажіть назву організації',
      }))
      return
    }

    if (edrpouError || hasLinkErrors(website, socialLinks)) return

    setIsSubmitting(true)

    // Порожні опис і сайт бекенд зберігає як null, тобто їх можна прибрати. Назву й ЄДРПОУ
    // надсилаємо лише у відхиленої організації: в інших статусах їх змінювати не можна
    const updatedData = {
      ...(isRejected ? { name: name.trim(), edrpou: edrpou || null } : {}),
      email: email.trim().toLowerCase(),
      phone,
      city_id: Number(cityId),
      description: description.trim() || null,
      website: website.trim() || null,
      social_links: cleanLinks(socialLinks),
      avatar,
    }

    // Чи пройшло збереження до того, як упало повторне подання: стан мутації тут не
    // годиться, бо `save` бачить об'єкт мутації з рендеру, у якому її викликали
    let isSaved = false
    try {
      // useUpdateOrganization сам оновлює /auth/me і каталог
      await updateMutation.mutateAsync(updatedData)
      isSaved = true
      if (shouldResubmit) await resubmitMutation.mutateAsync(organization.id)
      setSuccessMessage(
        shouldResubmit
          ? `Заявку подано повторно. Перевірка триває ${REVIEW_TERM}.`
          : 'Дані організації успішно збережено!',
      )
      // isSubmitting лишається true до переходу, щоб не можна було відправити форму вдруге
      timerRef.current = setTimeout(() => {
        void navigate(shouldResubmit ? '/organization/dashboard' : '/profile')
      }, 1500)
    } catch (err: unknown) {
      setIsSubmitting(false)
      // Помилки полів — під полями, решта — у плашці над формою
      const byField = getApiFieldErrors(err)
      const shown: Partial<Record<FieldWithError, string>> = {}
      for (const field of FIELDS_WITH_ERRORS) {
        if (byField[field]) shown[field] = byField[field]
      }
      if (shown.phone) setPhoneError(shown.phone)
      setFieldErrors(shown)
      const rest = getApiErrors(err).filter((item) => {
        const field = apiErrorField(item)
        return !(field && Object.hasOwn(shown, field))
      })
      const options = {
        fields: ORGANIZATION_FIELD_LABELS,
        messages: {
          organization_blocked:
            'Організацію заблоковано: змінювати її не можна',
        },
      }
      setErrorMessage(
        Object.keys(shown).length > 0
          ? (formatApiErrors(rest, options) ?? null)
          : getApiErrorMessage(
              err,
              isSaved
                ? 'Дані збережено, але подати заявку не вдалося. Спробуйте ще раз.'
                : 'Не вдалося зберегти зміни. Спробуйте ще раз.',
              options,
            ),
      )
    }
  }

  const isSaveDisabled =
    isSubmitting ||
    !isOrgLoaded ||
    Boolean(phoneError) ||
    Boolean(edrpouError) ||
    hasLinkErrors(website, socialLinks) ||
    cities.length === 0

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void save(canResubmit)
  }

  return (
    <div className="relative flex min-h-screen w-full flex-col justify-between bg-[#F7FBFF] overflow-x-hidden">
      {/* Верхня панель: "Редагувати організацію" та помаранчевий хрестик за макетом */}
      <div className="w-full">
        <div className="flex items-center justify-between px-8 pt-6 pb-4">
          <h1 className="font-head text-2xl font-normal text-main md:text-3xl">
            Редагувати організацію
          </h1>
          <button
            type="button"
            onClick={() => void navigate('/profile')}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl bg-peach text-black transition-transform hover:scale-105 active:scale-95"
            title="Закрити"
            aria-label="Закрити"
          >
            <X className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
        <div className="h-[2px] w-full bg-main" />
      </div>

      <div className="my-auto flex w-full justify-center px-4 py-8">
        <form
          onSubmit={handleSubmit}
          className="flex w-full max-w-xl flex-col items-center"
        >
          {citiesError && (
            <div className="mb-4 w-full rounded-lg bg-red-100 p-2.5 text-center text-xs text-red-700">
              {citiesError}
            </div>
          )}

          {errorMessage && (
            <div className="mb-4 w-full rounded-lg bg-red-100 p-2.5 text-center text-xs text-red-700">
              {errorMessage}
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="mb-4 w-full rounded-lg bg-green-100 p-2.5 text-center text-xs text-green-700"
            >
              {successMessage}
            </div>
          )}

          {isPending && (
            <div
              data-testid="organization-pending"
              className="mb-4 w-full rounded-lg border border-info bg-[#FFF8E6] p-3 text-xs text-black"
            >
              <p className="mb-1 text-sm font-medium">Заявка на перевірці</p>
              Адміністратор перевіряє організацію {REVIEW_TERM}. Сайт і
              соцмережі можна додати й зараз: вони допоможуть перевірці.
            </div>
          )}

          {isRejected && (
            <div
              data-testid="organization-rejected"
              className="mb-4 w-full rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-black"
            >
              <p className="mb-1 text-sm font-medium text-red-700">
                Заявку відхилено
              </p>
              {orgData?.rejection_reason && (
                <p className="mb-1 whitespace-pre-line">
                  <span className="font-medium">Причина:</span>{' '}
                  {orgData.rejection_reason}
                </p>
              )}
              <p>
                Виправте дані, зокрема назву чи код ЄДРПОУ, і подайте заявку
                знову: повторна перевірка триває {REVIEW_TERM}. Питання щодо
                перевірки —{' '}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
                  {SUPPORT_EMAIL}
                </a>
                .
              </p>
              {canResubmit ? (
                <p className="mt-2">
                  Організація вам більше не потрібна?{' '}
                  <button
                    type="button"
                    data-testid="organization-delete"
                    onClick={() => setIsDeleteOpen(true)}
                    disabled={isSubmitting}
                    className="cursor-pointer font-medium text-red-700 underline hover:text-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Видалити організацію
                  </button>
                </p>
              ) : (
                <p className="mt-1 text-black/70">
                  Подати заявку знову чи видалити організацію може лише її
                  власник.
                </p>
              )}
            </div>
          )}

          <div className="flex w-full flex-col gap-4">
            {/* Аватарку адміністратор не перевіряє: її змінюють у будь-якому статусі */}
            <OrgAvatarPicker
              value={avatar}
              onChange={setAvatar}
              disabled={isSubmitting || !isOrgLoaded}
            />

            {/* Назва: змінюється лише після відхилення */}
            <div className="flex flex-col gap-1">
              <FieldLabel>
                Назва організації {isRejected && <RequiredMark />}
              </FieldLabel>
              {isRejected ? (
                <input
                  type="text"
                  required
                  value={name}
                  maxLength={200}
                  onChange={(e) => {
                    setName(e.target.value)
                    clearFieldError('name')
                  }}
                  aria-invalid={Boolean(fieldErrors.name)}
                  className={inputClass('md', Boolean(fieldErrors.name))}
                />
              ) : (
                <input
                  type="text"
                  disabled
                  value={name}
                  className={lockedInputClass}
                  title="Назву перевіряє адміністратор"
                />
              )}
              {fieldErrors.name ? (
                <FieldError>{fieldErrors.name}</FieldError>
              ) : (
                !isRejected && (
                  <span className="text-[10px] text-gray-500">
                    Назву перевіряє адміністратор: змінити її можна лише після
                    відхилення заявки
                  </span>
                )
              )}
            </div>

            {/* Email * */}
            <div className="flex flex-col gap-1">
              <FieldLabel>
                Електронна пошта організації <RequiredMark />
              </FieldLabel>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass('md')}
              />
            </div>

            {/* Телефон * */}
            <div className="flex flex-col gap-1">
              <FieldLabel>
                Телефон <RequiredMark />
              </FieldLabel>
              <input
                type="tel"
                required
                value={phone}
                onChange={handlePhoneChange}
                className={inputClass('md', Boolean(phoneError))}
              />
              {phoneError && <FieldError>{phoneError}</FieldError>}
            </div>

            {/* Місто * */}
            <div className="flex flex-col gap-1">
              <FieldLabel>
                Місто <RequiredMark />
              </FieldLabel>
              <CityCombobox
                cities={cities}
                value={cityId}
                onChange={setCityId}
                disabled={cities.length === 0}
                inputClassName={inputClass('md')}
              />
            </div>

            {/* Код ЄДРПОУ: необов'язковий, змінюється лише після відхилення */}
            <div className="flex flex-col gap-1">
              <FieldLabel>Код ЄДРПОУ</FieldLabel>
              {isRejected ? (
                <input
                  type="text"
                  inputMode="numeric"
                  value={edrpou}
                  onChange={handleEdrpouChange}
                  placeholder="00000000 (8 цифр, якщо зареєстрована ГО)"
                  aria-invalid={Boolean(edrpouError)}
                  className={inputClass('md', Boolean(edrpouError))}
                />
              ) : (
                <input
                  type="text"
                  disabled
                  value={edrpou || 'Не вказано'}
                  className={lockedInputClass}
                  title="Код ЄДРПОУ перевіряє адміністратор"
                />
              )}
              {edrpouError ? (
                <FieldError>{edrpouError}</FieldError>
              ) : (
                <span className="text-[10px] text-gray-500">
                  {isRejected
                    ? 'Необов’язково. Порожнє поле прибирає код'
                    : 'Код перевіряє адміністратор: змінити його можна лише після відхилення заявки'}
                </span>
              )}
            </div>

            {/* Опис (необов’язковий) */}
            <div className="flex flex-col gap-1">
              <FieldLabel>Опис організації</FieldLabel>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={textareaClass}
              />
            </div>

            <OrganizationLinksFields
              website={website}
              onWebsiteChange={(value) => {
                setWebsite(value)
                clearFieldError('website')
              }}
              links={socialLinks}
              onLinksChange={(links) => {
                setSocialLinks(links)
                clearFieldError('social_links')
              }}
              errors={fieldErrors}
              disabled={isSubmitting}
            />
          </div>

          <div className="mt-8 flex flex-col items-center gap-3">
            <button
              type="submit"
              disabled={isSaveDisabled}
              className="flex h-11 min-w-56 cursor-pointer items-center justify-center rounded-xl bg-main px-6 text-sm font-medium text-black shadow-[0px_3px_4px_0px_rgba(26,44,74,0.25)] transition-all hover:bg-main-hover active:scale-95 disabled:bg-gray-300 disabled:cursor-not-allowed"
            >
              {isSubmitting
                ? 'Збереження...'
                : canResubmit
                  ? 'Зберегти й подати знову'
                  : 'Зберегти'}
            </button>
            {canResubmit && (
              <button
                type="button"
                onClick={() => void save(false)}
                disabled={isSaveDisabled}
                className="cursor-pointer text-xs text-black underline disabled:cursor-not-allowed disabled:opacity-50"
              >
                Лише зберегти, подати пізніше
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="h-14 w-full bg-main-light border-t-2 border-info" />

      {isDeleteOpen && organization && (
        <ConfirmDialog
          title="Видалити організацію?"
          confirmLabel="Видалити"
          pendingLabel="Видалення…"
          isPending={deleteMutation.isPending}
          onConfirm={() => {
            setDeleteError(null)
            deleteMutation.mutate(organization.id, {
              onError: (err) =>
                setDeleteError(
                  getApiErrorMessage(
                    err,
                    'Не вдалося видалити організацію. Спробуйте ще раз.',
                  ),
                ),
            })
          }}
          onCancel={() => {
            setIsDeleteOpen(false)
            setDeleteError(null)
          }}
        >
          Організацію «{orgData?.name ?? organization.name}» буде видалено
          назавжди разом із чернетками проєктів. Скасувати це не можна.
          {deleteError && (
            <p role="alert" className="mt-2 text-danger-strong">
              {deleteError}
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  )
}

export default EditOrganizationPage
