import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities'
import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import { useMyOrganization } from '@/features/organizations/hooks'
import addOrganizationIcon from '@/assets/icons/menu/add-organization.svg'
import logoutIcon from '@/assets/icons/menu/logout.svg'
import organizationIcon from '@/assets/icons/menu/organization.svg'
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
import { OrganizationCabinet } from '../components/OrganizationCabinet'
import {
  PageHeader,
  actionButtonClass,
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

/** Найдовша біографія, яку приймає бекенд */
const BIO_MAX_LENGTH = 2000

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

/** Поле форми редагування: блакитне, як і в інших формах сайту */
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

  // Редагування анкети — окрема сторінка в загальному макеті сайту (з шапкою й меню):
  // зверху кремова шапка, поля в двох картках, дії — у смузі, що лишається видимою внизу
  if (isEditing && form) {
    const isSaveDisabled =
      isSubmitting ||
      Boolean(phoneError) ||
      Boolean(birthDateLocalError) ||
      !form.city_id ||
      cities.length === 0
    return (
      <div className="flex flex-col">
        <PageHeader label="Редагування профілю">
          <div className="flex items-center gap-4 sm:gap-6">
            <UserAvatar
              userId={profile?.id ?? user?.id}
              size={80}
              className="size-16 shrink-0 rounded-full ring-4 ring-white sm:size-20"
            />
            <div className="flex min-w-0 flex-col gap-1">
              <nav aria-label="Навігаційний ланцюжок" className="text-sm">
                <ol
                  className={`flex flex-wrap items-center gap-1.5 ${pageHeaderMutedClass}`}
                >
                  <li>
                    <button
                      type="button"
                      onClick={cancelEditing}
                      disabled={isSubmitting}
                      className={`cursor-pointer underline-offset-2 hover:text-black hover:underline ${pageHeaderMutedClass}`}
                    >
                      Особистий кабінет
                    </button>
                  </li>
                  <li aria-hidden="true">›</li>
                  <li aria-current="page" className="text-black">
                    Редагування
                  </li>
                </ol>
              </nav>
              <h1 className="font-head text-3xl text-black sm:text-4xl">
                Редагувати профіль
              </h1>
            </div>
          </div>
        </PageHeader>

        <form
          onSubmit={handleSubmit}
          noValidate
          aria-label="Анкета волонтера"
          className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-3 pt-5 sm:px-8"
        >
          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-red-100 px-4 py-3 text-sm text-red-700"
            >
              {formError}
            </div>
          )}
          {citiesError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {citiesError}
            </div>
          )}

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <section aria-labelledby="edit-about-title" className={cardClass}>
              <h2 id="edit-about-title" className={cardTitleClass}>
                Про вас
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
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
              </div>
              <EditField
                label="Нікнейм"
                htmlFor="profile-nickname"
                hint="3–30 символів: латиниця, цифри, «_» і «.»"
              >
                <input
                  id="profile-nickname"
                  type="text"
                  required
                  maxLength={30}
                  value={form.nickname}
                  onChange={(e) => updateForm({ nickname: e.target.value })}
                  className={`h-10 ${editFieldClass()}`}
                />
              </EditField>
              {/* Порожня біографія зберігається як null */}
              <EditField
                label="Про себе"
                htmlFor="profile-bio"
                hint={`${form.bio.length} / ${BIO_MAX_LENGTH}`}
              >
                <textarea
                  id="profile-bio"
                  rows={5}
                  maxLength={BIO_MAX_LENGTH}
                  placeholder="Що вам цікаво, чим можете допомогти"
                  value={form.bio}
                  onChange={(e) => updateForm({ bio: e.target.value })}
                  className={`resize-y py-2 ${editFieldClass()}`}
                />
              </EditField>
            </section>

            <section
              aria-labelledby="edit-personal-title"
              className={cardClass}
            >
              <h2 id="edit-personal-title" className={cardTitleClass}>
                Особисті дані
              </h2>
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
                  aria-invalid={Boolean(phoneError)}
                  className={`h-10 ${editFieldClass(Boolean(phoneError))}`}
                />
              </EditField>
              <div className="grid gap-4 sm:grid-cols-2">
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
                    <option value="prefer_not_to_say">
                      Волію не вказувати
                    </option>
                    <option value="female">Жіноча</option>
                    <option value="male">Чоловіча</option>
                  </select>
                </EditField>
              </div>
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
                      {city.name}
                      {city.region && city.region !== city.name
                        ? ` (${city.region})`
                        : ''}
                    </option>
                  ))}
                </select>
              </EditField>
              <p className="text-xs text-[#5F6F82]">
                Пошту {profile?.email ? `(${profile.email}) ` : ''}тут не
                змінити: вона прив’язана до входу.
              </p>
            </section>
          </div>

          {/* Дії завжди під рукою: смуга прилипає до низу екрана, поки форма прокручується */}
          <div className="sticky bottom-0 z-10 -mx-3 flex flex-wrap items-center justify-end gap-3 border-t border-[#DCECFF] bg-white/95 px-3 py-3 backdrop-blur sm:-mx-8 sm:px-8">
            <button
              type="button"
              onClick={cancelEditing}
              disabled={isSubmitting}
              className="h-10 cursor-pointer rounded-full px-5 text-sm text-[#5F6F82] transition hover:bg-[#F7FBFF] hover:text-black disabled:cursor-not-allowed disabled:opacity-50"
            >
              Скасувати
            </button>
            <button
              type="submit"
              disabled={isSaveDisabled}
              className={`${actionButtonClass.primary} h-11 px-6`}
            >
              {isSubmitting ? 'Збереження...' : 'Зберегти зміни'}
            </button>
          </div>
        </form>
      </div>
    )
  }

  // Режим організації: дані з GET /organizations/me, цифри — з публічної сторінки
  if (isOrgMode && activeOrg) {
    const city = cities.find((c) => c.id === orgData?.city_id)
    return (
      <OrganizationCabinet
        org={activeOrg}
        orgData={orgData}
        cityLabel={
          city
            ? city.region && city.region !== city.name
              ? `${city.name} (${city.region})`
              : city.name
            : null
        }
        isLoading={isOrgLoading}
        error={orgError}
        onSwitchToVolunteer={() => switchMode('volunteer')}
        onChangeAccount={() => void changeAccount()}
        onLogout={handleLogout}
      />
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
                className={actionButtonClass.secondary}
              >
                <img src={addOrganizationIcon} alt="" width={18} height={18} />
                Створити організацію
              </button>
              {activeOrg && (
                <button
                  type="button"
                  onClick={() => switchMode('organization')}
                  className={actionButtonClass.secondary}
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
