import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities'
import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import { useMyOrganization } from '@/features/organizations/hooks'
import {
  canEditOrganization,
  getMembershipRoleLabel,
  getOrgStatusLabel,
} from '@/features/organizations/utils'
import addOrganizationIcon from '@/assets/icons/menu/add-organization.svg'
import closeIcon from '@/assets/icons/menu/close.svg'
import logoutIcon from '@/assets/icons/menu/logout.svg'
import organizationIcon from '@/assets/icons/menu/organization.svg'
import profileIcon from '@/assets/icons/menu/profile.svg'
import settingsIcon from '@/assets/icons/menu/settings.svg'
import { getApiErrorMessage, getApiFieldErrors } from '@/lib/errors'
import { kyivAge } from '@/lib/kyiv-time'
import { USER_FIELD_LABELS } from '@/features/users/utils'
import { isValidPhone, normalizePhone } from '@/lib/phone'
import type { Gender, VolunteerProfile } from '../api'
import {
  CompletedProjectsBlock,
  MyOrganizationsBlock,
} from '../components/ProfileHistory'
import { HoursHistoryCard, LevelCard } from '../components/ProfileLevel'
import {
  PageHeader,
  cardClass,
  cardTitleClass,
  pageHeaderMutedClass,
} from '@/components/ui'
import { useMyProfile, useUpdateMyProfile } from '../hooks'
import {
  changeAccount,
  setProfileMode,
  useActiveOrganization,
  useProfileMode,
  type ProfileMode,
} from '../profileMode'
import { UserAvatar } from '@/components/ui/UserAvatar'

/** Дані форми редагування анкети (поля PATCH /api/users/me) */
interface ProfileForm {
  first_name: string
  last_name: string
  nickname: string
  phone: string
  birth_date: string
  gender: Gender
  city_id: number | ''
  bio: string
}

const GENDER_LABELS: Record<Gender, string> = {
  prefer_not_to_say: 'Волію не вказувати',
  female: 'Жіноча',
  male: 'Чоловіча',
}

/** Ті самі обмеження, що й у бекенду: 3–30 символів, латиниця, цифри, «_» і «.» */
const NICKNAME_PATTERN = /^[A-Za-z0-9_.]{3,30}$/

/** Вікові межі бекенду (app.schemas.users): з 14 років, до 18 — лише зі згодою батьків */
const MIN_AGE = 14
const ADULT_AGE = 18

const PARENTAL_CONSENT_MISSING = `Згоду батьків під час реєстрації не надавали, тому вік має бути від ${ADULT_AGE} років`

/**
 * Помилка дати народження в анкеті або null. Згоду батьків дають лише під час реєстрації
 * (PATCH /api/users/me її не приймає), тож без неї бекенд не прийме вік до 18.
 * Порожню дату перевіряє handleSubmit.
 */
const birthDateProblem = (
  birthDate: string,
  hasParentalConsent: boolean,
): string | null => {
  if (!birthDate) return null
  const age = kyivAge(birthDate)
  if (age < MIN_AGE) {
    return `Платформою можуть користуватися особи від ${MIN_AGE} років`
  }
  if (age < ADULT_AGE && !hasParentalConsent) return PARENTAL_CONSENT_MISSING
  return null
}

/** 2026-11-05 → 05.11.2026 */
const formatDate = (isoDate: string): string => {
  const [year, month, day] = isoDate.split('-')
  return year && month && day ? `${day}.${month}.${year}` : isoDate
}

const toForm = (profile: VolunteerProfile): ProfileForm => ({
  first_name: profile.first_name,
  last_name: profile.last_name,
  nickname: profile.nickname,
  phone: profile.phone,
  birth_date: profile.birth_date,
  gender: profile.gender,
  city_id: profile.city_id,
  bio: profile.bio ?? '',
})

/** Заокруглена «пігулка» із макета: ім’я, пошта, роль. */
const Chip = ({
  children,
  tone = 'plain',
}: {
  children: ReactNode
  tone?: 'plain' | 'role'
}) => (
  <span
    className={`inline-flex h-8 items-center rounded-full border px-4 text-sm ${
      tone === 'role'
        ? 'border-main bg-[#DCECFF] text-main'
        : 'border-[#DCECFF] bg-white text-black'
    }`}
  >
    {children}
  </span>
)

/** Значення поля у режимі перегляду: «пігулка» фіксованої ширини, як у макеті (трохи більша). */
const ValuePill = ({
  children,
  multiline = false,
}: {
  children: ReactNode
  multiline?: boolean
}) => (
  <div
    className={`w-full max-w-[440px] border border-[#DCECFF] bg-white px-5 text-sm text-gray-700 ${
      multiline
        ? 'min-h-10 rounded-[20px] whitespace-pre-wrap py-2.5'
        : 'flex min-h-10 items-center rounded-full py-1.5'
    }`}
  >
    {children}
  </div>
)

/** Підпис ліворуч, значення або поле праворуч (на вузькому екрані — стовпчиком). */
const FieldRow = ({
  label,
  htmlFor,
  required = false,
  hint,
  hintIsError = false,
  children,
}: {
  label: string
  htmlFor?: string
  required?: boolean
  hint?: string
  hintIsError?: boolean
  children: ReactNode
}) => (
  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-6">
    <label
      htmlFor={htmlFor}
      className="flex shrink-0 items-center text-base font-bold whitespace-nowrap text-black sm:h-10 sm:w-48"
    >
      {label}
      {required && <span className="ml-1 text-red-500">*</span>}
    </label>
    <div className="flex w-full flex-col gap-1">
      {children}
      {hint && (
        <span
          className={`text-xs ${hintIsError ? 'text-red-500' : 'text-ink-muted'}`}
        >
          {hint}
        </span>
      )}
    </div>
  </div>
)

/** Поле форми редагування (макет «profile edit page», трохи збільшене): блакитне поле 40px висотою. */
const editFieldClass = (invalid = false) =>
  `w-full rounded-[7px] border bg-[#DCECFF] px-4 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none ${
    invalid ? 'border-red-500' : 'border-main'
  }`

/** Підпис над полем і підказка під ним. */
const EditField = ({
  label,
  htmlFor,
  hint,
  hintIsError = false,
  children,
}: {
  label: string
  htmlFor: string
  hint?: string | null
  hintIsError?: boolean
  children: ReactNode
}) => (
  <div className="flex flex-col gap-1.5">
    <label htmlFor={htmlFor} className="text-sm font-medium text-black">
      {label}
    </label>
    {children}
    {hint && (
      <span
        className={`text-xs ${hintIsError ? 'text-red-500' : 'text-ink-muted'}`}
      >
        {hint}
      </span>
    )}
  </div>
)

/** Друга за важливістю дія в картці профілю: світла кнопка з рамкою */
const secondaryActionClass =
  'flex h-10 cursor-pointer items-center gap-2 rounded-full border border-main/40 bg-[#DCECFF] px-4 text-sm font-medium text-black transition-colors hover:bg-[#cde2fe]'

/** Аватар, згенерований з id користувача: фото профілю бекенд не зберігає (R-02) */
const ProfileAvatar = ({ userId }: { userId: number | string | undefined }) => (
  <UserAvatar userId={userId} size={128} className="size-32" />
)

/** Блакитна кнопка дії з макета. */
const ActionButton = ({
  children,
  icon,
  iconSrc,
  type = 'button',
  onClick,
  disabled = false,
}: {
  children: ReactNode
  icon?: string
  iconSrc?: string
  type?: 'button' | 'submit'
  onClick?: () => void
  disabled?: boolean
}) => (
  <button
    type={type}
    onClick={onClick}
    disabled={disabled}
    className="flex h-11 min-w-[220px] cursor-pointer items-center gap-3 rounded-full border border-main/40 bg-[#DCECFF] px-5 text-sm font-medium text-black transition-colors hover:bg-[#cde2fe] disabled:cursor-not-allowed disabled:opacity-50"
  >
    {iconSrc && <img src={iconSrc} alt="" width={20} height={20} />}
    {icon && (
      <span aria-hidden="true" className="text-main">
        {icon}
      </span>
    )}
    {children}
  </button>
)

export const ProfilePage = () => {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { cities, error: citiesError } = useCities()

  // Повні дані анкети: у /auth/me немає міста, тому тягнемо їх з GET /users/me
  const {
    data: profile,
    isLoading: isProfileLoading,
    isError: isProfileError,
  } = useMyProfile()
  const profileError = isProfileError
    ? 'Не вдалося завантажити дані профілю. Оновіть сторінку.'
    : null
  const { mutateAsync: saveProfile, isPending: isSubmitting } =
    useUpdateMyProfile()

  // Профіль активної організації (їх може бути кілька, SCRUM-158), якщо вона є
  const { organization: activeOrg } = useActiveOrganization()
  const hasOrganization = Boolean(activeOrg)
  const {
    data,
    isLoading: isOrgLoading,
    isError: isOrgError,
  } = useMyOrganization(hasOrganization, activeOrg?.id)
  const orgData = hasOrganization ? (data ?? null) : null
  const orgError = isOrgError
    ? 'Не вдалося завантажити дані організації. Оновіть сторінку.'
    : null

  // Режим профілю (волонтер / організація) — перемикається в меню чи кнопкою тут
  const isOrgMode = useProfileMode() === 'organization'
  const switchMode = (mode: ProfileMode) => {
    setProfileMode(mode)
    window.scrollTo({ top: 0 })
  }

  // Режим редагування анкети
  const [isEditing, setIsEditing] = useState(false)
  const [form, setForm] = useState<ProfileForm | null>(null)
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  // Помилка бекенду для дати народження (показуємо під полем); зникає, щойно дату змінили
  const [birthDateApiError, setBirthDateApiError] = useState<string | null>(
    null,
  )
  const [isSaved, setIsSaved] = useState(false)

  const birthDateLocalError = form
    ? birthDateProblem(form.birth_date, profile?.parental_consent ?? false)
    : null
  const birthDateError = birthDateLocalError ?? birthDateApiError

  const handleLogout = () => {
    setProfileMode('volunteer')
    logout()
    void navigate('/login')
  }

  const startEditing = () => {
    if (!profile) return
    // Форма береться зі збережених даних, щоб «Скасувати» повертав попередній вигляд
    setForm(toForm(profile))
    setPhoneError(null)
    setFormError(null)
    setBirthDateApiError(null)
    setIsSaved(false)
    setIsEditing(true)
  }

  // «Редагувати профіль» у меню відкриває сторінку одразу в режимі редагування:
  // navigate('/profile', { state: { edit: true } }). Вмикаємо його один раз на кожен
  // такий перехід, щойно є дані анкети (оновлення стану під час рендеру, без ефекту)
  const wantsEdit = Boolean((location.state as { edit?: boolean } | null)?.edit)
  const [handledEditKey, setHandledEditKey] = useState<string | null>(null)
  if (wantsEdit && profile && handledEditKey !== location.key) {
    setHandledEditKey(location.key)
    setForm(toForm(profile))
    setPhoneError(null)
    setFormError(null)
    setBirthDateApiError(null)
    setIsSaved(false)
    setIsEditing(true)
  }
  // Прибираємо прапорець з історії, щоб оновлення сторінки не відкривало форму знову
  useEffect(() => {
    if (wantsEdit && handledEditKey === location.key) {
      void navigate('/profile', { replace: true, state: null })
    }
  }, [wantsEdit, handledEditKey, location.key, navigate])

  const cancelEditing = () => {
    setPhoneError(null)
    setFormError(null)
    setBirthDateApiError(null)
    setIsEditing(false)
  }

  const updateForm = (patch: Partial<ProfileForm>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev))
  }

  const handlePhoneChange = (e: ChangeEvent<HTMLInputElement>) => {
    const cleaned = normalizePhone(e.target.value)
    updateForm({ phone: cleaned })
    setPhoneError(
      isValidPhone(cleaned) ? null : 'Формат: +380XXXXXXXXX (9 цифр)',
    )
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setBirthDateApiError(null)
    if (!form) return

    if (!form.first_name.trim() || !form.last_name.trim()) {
      setFormError('Ім’я та прізвище не можуть бути порожніми')
      return
    }
    if (!NICKNAME_PATTERN.test(form.nickname.trim())) {
      setFormError('Нікнейм: від 3 до 30 символів — латиниця, цифри, «_» і «.»')
      return
    }
    if (!form.birth_date) {
      setFormError('Вкажіть дату народження')
      return
    }
    // Текст уже показано під полем
    if (birthDateLocalError) return
    if (!isValidPhone(form.phone)) {
      setPhoneError('Введіть коректний номер телефону (+380XXXXXXXXX)')
      return
    }
    if (!form.city_id) {
      setFormError('Оберіть місто зі списку')
      return
    }

    try {
      // Контракт PATCH /api/users/me (app.schemas.users.UserUpdate)
      await saveProfile({
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        nickname: form.nickname.trim(),
        phone: form.phone,
        birth_date: form.birth_date,
        gender: form.gender,
        city_id: Number(form.city_id),
        // Порожній опис бекенд зберігає як null, тобто біографію можна прибрати
        bio: form.bio.trim() || null,
      })
      setIsEditing(false)
      setIsSaved(true)
    } catch (err: unknown) {
      // Бекенд перевіряє вік ще раз (parental_consent_required тощо): показуємо під полем
      const birthDateApi = getApiFieldErrors(err, {
        parental_consent_required: PARENTAL_CONSENT_MISSING,
      }).birth_date
      if (birthDateApi) {
        setBirthDateApiError(birthDateApi)
        return
      }
      setFormError(
        getApiErrorMessage(
          err,
          'Не вдалося зберегти зміни. Спробуйте ще раз.',
          {
            fields: USER_FIELD_LABELS,
          },
        ),
      )
    }
  }

  const roleLabel = user?.role === 'admin' ? 'Адміністратор' : 'Волонтер'

  // Режим редагування — окремий екран за макетом «profile edit page»
  if (isEditing && form) {
    return (
      // Як «Редагувати організацію»: окремий екран поверх шапки сайту (без логотипа й меню)
      <div className="fixed inset-0 z-40 flex flex-col justify-between overflow-y-auto bg-[#F7FBFF]">
        <div className="w-full">
          <div className="flex w-full items-center justify-between gap-4 px-8 pt-6 pb-4">
            <h1 className="font-head text-2xl font-normal text-main sm:text-3xl">
              Редагувати профіль
            </h1>
            <button
              type="button"
              onClick={cancelEditing}
              disabled={isSubmitting}
              aria-label="Скасувати редагування"
              title="Скасувати"
              className="flex h-[46px] w-[55px] shrink-0 cursor-pointer items-center justify-center rounded-[11px] bg-[#F8B26C] transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <img src={closeIcon} alt="" width={35} height={35} />
            </button>
          </div>
          <div className="h-1 bg-main" />
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mx-auto flex w-full max-w-[1040px] flex-col gap-8 px-4 py-8 sm:px-8"
        >
          <div className="flex justify-center">
            <ProfileAvatar userId={profile?.id ?? user?.id} />
          </div>

          {formError && (
            <div className="rounded-lg bg-red-100 p-3 text-center text-sm text-red-700">
              {formError}
            </div>
          )}
          {citiesError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-center text-sm font-medium text-red-700">
              {citiesError}
            </div>
          )}

          <div className="mx-auto grid w-full max-w-[420px] gap-x-12 gap-y-5 lg:max-w-none lg:grid-cols-[minmax(0,320px)_1fr_minmax(0,320px)]">
            {/* Ліва колонка */}
            <div className="flex flex-col gap-5">
              <EditField label="Ім’я" htmlFor="profile-first-name">
                <input
                  id="profile-first-name"
                  type="text"
                  required
                  value={form.first_name}
                  onChange={(e) => updateForm({ first_name: e.target.value })}
                  className={`h-10 ${editFieldClass()}`}
                />
              </EditField>
              <EditField label="Прізвище" htmlFor="profile-last-name">
                <input
                  id="profile-last-name"
                  type="text"
                  required
                  value={form.last_name}
                  onChange={(e) => updateForm({ last_name: e.target.value })}
                  className={`h-10 ${editFieldClass()}`}
                />
              </EditField>
              <EditField label="Нікнейм" htmlFor="profile-nickname">
                <input
                  id="profile-nickname"
                  title="3–30 символів: латиниця, цифри, «_» і «.»"
                  type="text"
                  required
                  maxLength={30}
                  value={form.nickname}
                  onChange={(e) => updateForm({ nickname: e.target.value })}
                  className={`h-10 ${editFieldClass()}`}
                />
              </EditField>
              <EditField
                label="Дата народження"
                htmlFor="profile-birth-date"
                hint={birthDateError}
                hintIsError
              >
                <input
                  id="profile-birth-date"
                  type="date"
                  required
                  value={form.birth_date}
                  onChange={(e) => {
                    updateForm({ birth_date: e.target.value })
                    setBirthDateApiError(null)
                  }}
                  aria-invalid={Boolean(birthDateError)}
                  className={`h-10 ${editFieldClass(Boolean(birthDateError))}`}
                />
              </EditField>
            </div>

            {/* «Зберегти» посередині (на телефоні — під полями) */}
            <div className="order-last flex items-center justify-center pt-2 lg:order-none lg:pt-0">
              <button
                type="submit"
                disabled={
                  isSubmitting ||
                  Boolean(phoneError) ||
                  Boolean(birthDateLocalError) ||
                  !form.city_id ||
                  cities.length === 0
                }
                className="h-[52px] w-[200px] cursor-pointer rounded-full bg-main text-base font-medium text-black shadow-[0px_3px_4px_0px_rgba(26,44,74,0.25)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? 'Збереження...' : 'Зберегти'}
              </button>
            </div>

            {/* Права колонка */}
            <div className="flex flex-col gap-5">
              {/* Значення відповідають GenderEnum бекенду */}
              <EditField label="Стать" htmlFor="profile-gender">
                <select
                  id="profile-gender"
                  value={form.gender}
                  onChange={(e) =>
                    updateForm({ gender: e.target.value as Gender })
                  }
                  className={`h-10 ${editFieldClass()}`}
                >
                  <option value="prefer_not_to_say">Волію не вказувати</option>
                  <option value="female">Жіноча</option>
                  <option value="male">Чоловіча</option>
                </select>
              </EditField>
              {/* Порожня біографія зберігається як null */}
              <EditField label="Біографія" htmlFor="profile-bio">
                <textarea
                  id="profile-bio"
                  rows={1}
                  maxLength={2000}
                  placeholder="Біографія"
                  value={form.bio}
                  onChange={(e) => updateForm({ bio: e.target.value })}
                  className={`min-h-10 resize-y py-2 ${editFieldClass()}`}
                />
              </EditField>
              <EditField
                label="Телефон"
                htmlFor="profile-phone"
                hint={phoneError}
                hintIsError
              >
                <input
                  id="profile-phone"
                  type="tel"
                  required
                  placeholder="+380"
                  value={form.phone}
                  onChange={handlePhoneChange}
                  className={`h-10 ${editFieldClass(Boolean(phoneError))}`}
                />
              </EditField>
              <EditField
                label="Місто"
                htmlFor="profile-city"
                hint={
                  cities.length === 0 && !citiesError
                    ? 'Список міст ще завантажується'
                    : null
                }
              >
                <select
                  id="profile-city"
                  value={form.city_id}
                  onChange={(e) =>
                    updateForm({
                      city_id: e.target.value ? Number(e.target.value) : '',
                    })
                  }
                  className={`h-10 ${editFieldClass()}`}
                >
                  {form.city_id === '' && (
                    <option value="" disabled>
                      {cities.length > 0
                        ? 'Оберіть місто'
                        : 'Завантаження міст...'}
                    </option>
                  )}
                  {cities.map((city) => (
                    <option key={city.id} value={city.id}>
                      {city.name} {city.region ? `(${city.region})` : ''}
                    </option>
                  ))}
                </select>
              </EditField>
            </div>
          </div>
        </form>

        <div className="h-14 w-full shrink-0 border-t-2 border-info bg-[#DCECFF]" />
      </div>
    )
  }

  // Режим організації: та сама розмітка, але з даними організації з GET /organizations/me.
  // Списки проєктів і учасників — окрема задача (SCRUM-131)
  if (isOrgMode && activeOrg) {
    const org = activeOrg
    const city = cities.find((c) => c.id === orgData?.city_id)
    return (
      <div className="flex flex-col">
        <div className="border-y border-info bg-cream px-3 py-1">
          <h1 className="text-3xl font-normal text-black">
            Кабінет організації
          </h1>
        </div>

        <div className="flex w-full flex-col gap-5 px-3 py-4">
          <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
            <div className="flex size-32 shrink-0 items-center justify-center rounded-full bg-main">
              <img
                src={organizationIcon}
                alt=""
                width={72}
                height={72}
                className="brightness-0 invert"
              />
            </div>
            <div className="flex flex-col items-start gap-3">
              <Chip>{orgData?.name ?? org.name}</Chip>
              {orgData?.email && <Chip>{orgData.email}</Chip>}
              <Chip tone="role">Організація</Chip>
            </div>
          </div>

          <div className="h-0.5 w-full bg-[#DCECFF]" />

          {isOrgLoading ? (
            <div className="text-sm text-ink-muted">
              Завантаження даних організації...
            </div>
          ) : orgError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-center text-sm font-medium text-red-700">
              {orgError}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <FieldRow label="Назва">
                <ValuePill>{orgData?.name ?? org.name}</ValuePill>
              </FieldRow>
              <FieldRow label="Електронна пошта">
                <ValuePill>{orgData?.email ?? '—'}</ValuePill>
              </FieldRow>
              <FieldRow label="Телефон">
                <ValuePill>{orgData?.phone ?? '—'}</ValuePill>
              </FieldRow>
              <FieldRow label="Місто">
                <ValuePill>
                  {city
                    ? `${city.name}${city.region ? ` (${city.region})` : ''}`
                    : 'Не вказано'}
                </ValuePill>
              </FieldRow>
              <FieldRow label="Код ЄДРПОУ">
                <ValuePill>{orgData?.edrpou || 'Не вказано'}</ValuePill>
              </FieldRow>
              <FieldRow label="Статус">
                <ValuePill>
                  {getOrgStatusLabel(org.status) ?? 'Невідомий'}
                </ValuePill>
              </FieldRow>
              <FieldRow label="Ваша роль">
                <ValuePill>{getMembershipRoleLabel(org)}</ValuePill>
              </FieldRow>
              <FieldRow label="Опис">
                <ValuePill multiline>
                  {orgData?.description || 'Опис відсутній'}
                </ValuePill>
              </FieldRow>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
            {canEditOrganization(org) && (
              <ActionButton
                onClick={() => void navigate('/organization/edit')}
                iconSrc={settingsIcon}
              >
                Редагувати організацію
              </ActionButton>
            )}
            <ActionButton
              onClick={() => switchMode('volunteer')}
              iconSrc={profileIcon}
            >
              Переключити на волонтера
            </ActionButton>
            <ActionButton
              onClick={() => void changeAccount()}
              iconSrc={profileIcon}
            >
              Змінити профіль
            </ActionButton>
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-[#E14848] bg-white px-5 text-sm font-medium text-[#E14848] transition-colors hover:bg-red-50"
            >
              <img src={logoutIcon} alt="" width={18} height={18} /> Вийти
            </button>
          </div>
        </div>
      </div>
    )
  }

  const fullName =
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    user?.name ||
    'Користувач'
  const cityLabel = profile?.city
    ? profile.city.region && profile.city.region !== profile.city.name
      ? `${profile.city.name} (${profile.city.region})`
      : profile.city.name
    : null

  return (
    <div className="flex flex-col">
      {/*
        Кремова шапка: хто це і що можна зробити. Нижче головне — рівень та історія участі,
        збоку довідкові дані
      */}
      <PageHeader label="Профіль волонтера">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
          <div className="flex min-w-0 flex-1 items-center gap-4 sm:gap-6">
            <UserAvatar
              userId={profile?.id ?? user?.id}
              size={112}
              className="size-20 shrink-0 self-start rounded-full ring-4 ring-white sm:size-28 sm:self-center"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <p className={`text-sm ${pageHeaderMutedClass}`}>
                Особистий кабінет
              </p>
              <h1
                data-testid="profile-name"
                className="font-head text-3xl break-words text-black sm:text-4xl"
              >
                {fullName}
              </h1>
              {profile && (
                <p className={`text-sm break-words ${pageHeaderMutedClass}`}>
                  @{profile.nickname}
                  {cityLabel && ` · ${cityLabel}`}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex h-8 items-center rounded-full bg-white px-4 text-sm text-black">
                  {roleLabel}
                </span>
                {profile && (
                  <span className="inline-flex h-8 items-center rounded-full bg-info px-4 text-sm text-black">
                    {EXPERIENCE_LABELS[profile.experience_level]}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Дії профілю; ті самі є й у меню ☰ */}
          <div className="flex flex-col gap-3 sm:items-end">
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <button
                type="button"
                onClick={startEditing}
                disabled={isProfileLoading || !profile}
                className="flex h-10 cursor-pointer items-center gap-2 rounded-full bg-main px-5 text-sm font-medium text-black transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                Редагувати профіль
              </button>
              {/* Нову організацію можна створити завжди, навіть якщо вже є (SCRUM-158) */}
              <button
                type="button"
                onClick={() => void navigate('/organization/create')}
                className={secondaryActionClass}
              >
                <img src={addOrganizationIcon} alt="" width={18} height={18} />
                Створити організацію
              </button>
              {activeOrg && (
                <button
                  type="button"
                  onClick={() => switchMode('organization')}
                  className={secondaryActionClass}
                >
                  <img src={organizationIcon} alt="" width={18} height={18} />
                  Переключити на організацію
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm sm:justify-end">
              <button
                type="button"
                onClick={() => void changeAccount()}
                className={`cursor-pointer underline-offset-2 hover:text-black hover:underline ${pageHeaderMutedClass}`}
              >
                Змінити профіль
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex cursor-pointer items-center gap-1.5 text-danger underline-offset-2 hover:underline"
              >
                <img src={logoutIcon} alt="" width={14} height={14} />
                Вийти
              </button>
            </div>
          </div>
        </div>
      </PageHeader>

      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-3 py-5 sm:px-8">
        {isSaved && (
          <div
            role="status"
            className="rounded-lg border border-green-200 bg-green-50 p-3 text-center text-sm font-medium text-green-700"
          >
            Дані профілю збережено!
          </div>
        )}

        {isProfileLoading ? (
          <div
            className="grid animate-pulse gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]"
            aria-busy="true"
          >
            <div className="h-56 rounded-xl bg-[#DCECFF]" />
            <div className="h-56 rounded-xl bg-[#DCECFF]" />
          </div>
        ) : profileError || !profile ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-center text-sm font-medium text-red-700">
            {profileError ??
              'Не вдалося завантажити дані профілю. Оновіть сторінку.'}
          </div>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]">
            {/* Головне: рівень, прогрес і за що нараховано години (SCRUM-150) */}
            <div className="flex min-w-0 flex-col gap-5">
              <LevelCard profile={profile} />
              <HoursHistoryCard />
            </div>

            {/* Довідкове: анкета, організації й завершені проєкти (SCRUM-155) */}
            <div className="flex min-w-0 flex-col gap-5">
              <section
                aria-labelledby="personal-data-title"
                data-testid="personal-data"
                className={cardClass}
              >
                <h2 id="personal-data-title" className={cardTitleClass}>
                  Особисті дані
                </h2>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  {(
                    [
                      ['Пошта', profile.email, true],
                      ['Телефон', profile.phone],
                      ['Дата народження', formatDate(profile.birth_date)],
                      ['Стать', GENDER_LABELS[profile.gender]],
                      ['Місто', cityLabel ?? 'Не вказано'],
                    ] as const
                  ).map(([label, value, wide]) => (
                    <div
                      key={label}
                      className={`flex min-w-0 flex-col gap-0.5 ${wide ? 'col-span-2' : ''}`}
                    >
                      <dt className="text-xs text-[#5F6F82]">{label}</dt>
                      <dd className="break-words text-black">{value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-col gap-1 border-t border-[#DCECFF] pt-3">
                  <h3 className="text-xs font-normal text-[#5F6F82]">
                    Про себе
                  </h3>
                  <p className="text-sm break-words whitespace-pre-wrap text-black">
                    {profile.bio || 'Ще нічого не написано.'}
                  </p>
                </div>
              </section>
              <MyOrganizationsBlock />
              <CompletedProjectsBlock />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default ProfilePage
