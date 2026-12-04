import { useState } from 'react'
import type { FormEvent, ChangeEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { RegistrationPayload } from '@/features/auth/api'
import { useAuth, useRegister } from '@/features/auth/hooks'
import {
  getApiErrorMessage,
  getApiFieldErrors,
  type ApiFieldError,
} from '@/lib/errors'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import {
  FieldError,
  FieldLabel,
  RequiredMark,
} from '@/components/ui/Typography'
import {
  inputClass,
  selectClass,
  textareaClass,
} from '@/components/ui/formStyles'
import { Logo } from '@/components/ui/Logo'
import { useCities } from '@/features/cities/hooks'
import { kyivAge } from '@/lib/kyiv-time'
import { PHONE_PREFIX, isValidPhone, normalizePhone } from '@/lib/phone'

/** Вікові межі бекенду (app.schemas.users): з 14 років, до 18 — зі згодою батьків */
const MIN_AGE = 14
const ADULT_AGE = 18

type RegistrationField = keyof RegistrationPayload
type FieldErrors = Partial<Record<RegistrationField, string>>

const CONSENT_REQUIRED = 'Без цієї згоди зареєструватися не можна'
const PERSON_NAME_RULES =
  'Лише літери, до 100 символів; апостроф, дефіс чи пробіл — тільки між літерами'

/**
 * Помилки полів від бекенду українською: англійський `msg` бекенду користувачеві не
 * показуємо, а правила поля ті самі, що в app.schemas.users.RegistrationRequest
 */
const FIELD_ERROR_MESSAGES: Record<RegistrationField, string> = {
  first_name: PERSON_NAME_RULES,
  last_name: PERSON_NAME_RULES,
  nickname: '3–30 символів: латиниця, цифри, «_» і «.»',
  phone: 'Введіть коректний номер телефону (+380XXXXXXXXX)',
  birth_date: `Перевірте дату народження: платформою можуть користуватися особи від ${MIN_AGE} років`,
  gender: 'Оберіть стать зі списку',
  city_id: 'Оберіть місто зі списку',
  bio: 'Не більше 2000 символів',
  parental_consent: `До ${ADULT_AGE} років без згоди батьків або опікунів зареєструватися не можна`,
  terms_consent: CONSENT_REQUIRED,
  personal_data_consent: CONSENT_REQUIRED,
}

const isRegistrationField = (field: string): field is RegistrationField =>
  Object.hasOwn(FIELD_ERROR_MESSAGES, field)

const fieldErrorMessage = (field: RegistrationField, error: ApiFieldError) =>
  error.type === 'nickname_taken'
    ? 'Цей нікнейм уже зайнято. Оберіть інший.'
    : FIELD_ERROR_MESSAGES[field]

export const RegistrationCompletePage = () => {
  const { user } = useAuth()
  const registerMutation = useRegister()
  const navigate = useNavigate()
  const { cities, error: citiesError } = useCities()

  // 1. Стан полів форми. Ім'я та прізвище від Google вже є в /auth/me (useAuth),
  // решту користувач вводить сам — жодних тестових значень за замовчуванням
  const [firstName, setFirstName] = useState(user?.firstName ?? '')
  const [lastName, setLastName] = useState(user?.lastName ?? '')
  const [nickname, setNickname] = useState(user?.nickname ?? '')
  const [phone, setPhone] = useState(PHONE_PREFIX)
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [gender, setGender] = useState<'prefer_not_to_say' | 'female' | 'male'>(
    'prefer_not_to_say',
  )
  const [cityId, setCityId] = useState<number | ''>('')
  const [bio, setBio] = useState('')

  // 2. Згоди (R-05, R-06): без них бекенд акаунт не створить
  const [termsConsent, setTermsConsent] = useState(false)
  const [personalDataConsent, setPersonalDataConsent] = useState(false)
  const [parentalConsent, setParentalConsent] = useState(false)

  // Вік за датою народження, як його рахує бекенд. Поки рік не дописано («0002-…»),
  // вік виходить нереальним, і жодної підказки не показуємо
  const age = dateOfBirth ? kyivAge(dateOfBirth) : null
  const isTooYoung = age !== null && age < MIN_AGE
  const isMinor = age !== null && age >= MIN_AGE && age < ADULT_AGE

  // Стан помилок
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  // Помилки під полями: від бекенду або з перевірки під час відправки. Помилка поля
  // зникає, щойно його змінили
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  const clearFieldError = (field: RegistrationField) =>
    setFieldErrors((prev) =>
      prev[field] ? { ...prev, [field]: undefined } : prev,
    )

  const birthDateError = isTooYoung
    ? `Платформою можуть користуватися особи від ${MIN_AGE} років`
    : fieldErrors.birth_date
  const phoneMessage = phoneError ?? fieldErrors.phone

  // 3. Форматування та валідація номера телефону (+380...)
  const handlePhoneChange = (e: ChangeEvent<HTMLInputElement>) => {
    const cleaned = normalizePhone(e.target.value)
    setPhone(cleaned)
    clearFieldError('phone')
    setPhoneError(
      isValidPhone(cleaned)
        ? null
        : 'Формат: +380XXXXXXXXX (9 цифр після +380)',
    )
  }

  // 4. Відправка форми реєстрації
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setFieldErrors({})

    if (!isValidPhone(phone)) {
      setPhoneError('Введіть коректний номер телефону (+380XXXXXXXXX)')
      return
    }

    if (!cityId) {
      setFieldErrors({ city_id: FIELD_ERROR_MESSAGES.city_id })
      return
    }

    // Чекбокси згод мають required, тож браузер не відправить форму без них; це —
    // запасна перевірка з українським текстом замість англійської помилки бекенду
    if (isTooYoung) return
    if (
      !termsConsent ||
      !personalDataConsent ||
      (isMinor && !parentalConsent)
    ) {
      setErrorMessage('Щоб зареєструватися, позначте всі обов’язкові згоди')
      return
    }

    setIsSubmitting(true)

    try {
      // Контракт запиту для бекенду (app.schemas.users.RegistrationRequest)
      const payload = {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        nickname: nickname.trim() || null,
        phone,
        birth_date: dateOfBirth, // саме birth_date, як вимагає Pydantic!
        gender,
        city_id: Number(cityId),
        bio: bio.trim() || null,
        // Згода батьків має сенс лише для 14–17: дорослому чекбокс не показуємо
        parental_consent: isMinor && parentalConsent,
        terms_consent: termsConsent,
        personal_data_consent: personalDataConsent,
      }

      await registerMutation.mutateAsync(payload)

      // useRegister вже оновив /auth/me (бекенд замінив cookie registration на session)
      void navigate('/profile', { replace: true })
    } catch (err: unknown) {
      // Помилки полів (422, 409 nickname_taken) показуємо під полями. Якщо бекенд
      // забракував згоду батьків, бо за київським часом уже настав інший день, чекбокс
      // з'явиться сам: вік перераховується під час рендеру
      const apiFieldErrors = Object.entries(getApiFieldErrors(err)).flatMap(
        ([field, error]) =>
          error && isRegistrationField(field)
            ? [[field, fieldErrorMessage(field, error)] as const]
            : [],
      )
      if (apiFieldErrors.length > 0) {
        setFieldErrors(Object.fromEntries(apiFieldErrors))
        setErrorMessage('Перевірте поля, позначені червоним')
      } else {
        // Решта: рядок detail (напр. 409, акаунт уже є) або мережева помилка
        setErrorMessage(
          getApiErrorMessage(
            err,
            'Не вдалося завершити реєстрацію. Спробуйте ще раз.',
          ),
        )
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-screen w-full flex-col justify-between bg-[#F7FBFF] overflow-x-hidden">
      {/* Верхня панель: Логотип і синя роздільна смужка за макетом Figma */}
      <div className="w-full">
        <div className="px-8 pt-6 pb-4">
          <Logo />
        </div>
        <div className="h-[2px] w-full bg-main" />
      </div>

      {/* Центральна частина: 2 колонки інпутів за макетом */}
      <div className="my-auto flex w-full justify-center px-4 py-8">
        <form
          onSubmit={handleSubmit}
          className="flex w-full max-w-3xl flex-col items-center"
        >
          {citiesError && (
            <div className="mb-4 w-full rounded bg-red-100 p-2 text-center text-xs text-red-700">
              {citiesError}
            </div>
          )}
          {errorMessage && (
            <div className="mb-4 w-full rounded bg-red-100 p-2 text-center text-xs text-red-700">
              {errorMessage}
            </div>
          )}

          <div className="grid w-full grid-cols-1 gap-x-12 gap-y-4 md:grid-cols-2">
            {/* Ліва колонка */}
            <div className="flex flex-col gap-4">
              {/* Ім'я * */}
              <div className="flex flex-col gap-1">
                <FieldLabel>
                  Ім’я <RequiredMark />
                </FieldLabel>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value)
                    clearFieldError('first_name')
                  }}
                  aria-invalid={Boolean(fieldErrors.first_name)}
                  placeholder="Петро"
                  className={inputClass('sm', Boolean(fieldErrors.first_name))}
                />
                {fieldErrors.first_name && (
                  <FieldError>{fieldErrors.first_name}</FieldError>
                )}
              </div>

              {/* Прізвище * */}
              <div className="flex flex-col gap-1">
                <FieldLabel>
                  Прізвище <RequiredMark />
                </FieldLabel>
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => {
                    setLastName(e.target.value)
                    clearFieldError('last_name')
                  }}
                  aria-invalid={Boolean(fieldErrors.last_name)}
                  placeholder="Петренко"
                  className={inputClass('sm', Boolean(fieldErrors.last_name))}
                />
                {fieldErrors.last_name && (
                  <FieldError>{fieldErrors.last_name}</FieldError>
                )}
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
                  placeholder="+380"
                  aria-invalid={Boolean(phoneMessage)}
                  className={inputClass('sm', Boolean(phoneMessage))}
                />
                {phoneMessage && <FieldError>{phoneMessage}</FieldError>}
              </div>

              {/* Місто * (Select із довідника міст бекенду) */}
              <div className="flex flex-col gap-1">
                <FieldLabel>
                  Місто <RequiredMark />
                </FieldLabel>
                <CityCombobox
                  cities={cities}
                  value={cityId}
                  onChange={(id) => {
                    setCityId(id)
                    clearFieldError('city_id')
                  }}
                  disabled={cities.length === 0}
                  inputClassName={inputClass(
                    'sm',
                    Boolean(fieldErrors.city_id),
                  )}
                />
                {fieldErrors.city_id && (
                  <FieldError>{fieldErrors.city_id}</FieldError>
                )}
              </div>
            </div>

            {/* Права колонка */}
            <div className="flex flex-col gap-4">
              {/* Нікнейм (без зірочки в макеті) */}
              <div className="flex flex-col gap-1">
                <FieldLabel>Нікнейм</FieldLabel>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => {
                    setNickname(e.target.value)
                    clearFieldError('nickname')
                  }}
                  aria-invalid={Boolean(fieldErrors.nickname)}
                  placeholder="petrenkopetro111"
                  className={inputClass('sm', Boolean(fieldErrors.nickname))}
                />
                {fieldErrors.nickname && (
                  <FieldError>{fieldErrors.nickname}</FieldError>
                )}
              </div>

              {/* Дата народження * */}
              <div className="flex flex-col gap-1">
                <FieldLabel>
                  Дата народження <RequiredMark />
                </FieldLabel>
                <input
                  type="date"
                  required
                  value={dateOfBirth}
                  onChange={(e) => {
                    setDateOfBirth(e.target.value)
                    clearFieldError('birth_date')
                  }}
                  aria-invalid={Boolean(birthDateError)}
                  className={inputClass('sm', Boolean(birthDateError))}
                />
                {birthDateError && <FieldError>{birthDateError}</FieldError>}
              </div>

              {/* Стать * (значення відповідають GenderEnum бекенду) */}
              <div className="flex flex-col gap-1">
                <FieldLabel>
                  Стать <RequiredMark />
                </FieldLabel>
                <select
                  value={gender}
                  onChange={(e) => {
                    setGender(
                      e.target.value as 'prefer_not_to_say' | 'female' | 'male',
                    )
                    clearFieldError('gender')
                  }}
                  aria-invalid={Boolean(fieldErrors.gender)}
                  className={selectClass('sm')}
                >
                  <option value="prefer_not_to_say">Волію не вказувати</option>
                  <option value="female">Жіноча</option>
                  <option value="male">Чоловіча</option>
                </select>
                {fieldErrors.gender && (
                  <FieldError>{fieldErrors.gender}</FieldError>
                )}
              </div>

              {/* Про себе (без зірочки в макеті; бекенд приймає до 2000 символів) */}
              <div className="flex flex-col gap-1">
                <FieldLabel>Про себе</FieldLabel>
                <textarea
                  rows={5}
                  maxLength={2000}
                  value={bio}
                  onChange={(e) => {
                    setBio(e.target.value)
                    clearFieldError('bio')
                  }}
                  aria-invalid={Boolean(fieldErrors.bio)}
                  placeholder="Розкажіть про себе: досвід, інтереси, чим хочете допомагати"
                  className={`min-h-28 resize-y ${textareaClass}`}
                />
                {fieldErrors.bio && <FieldError>{fieldErrors.bio}</FieldError>}
              </div>
            </div>
          </div>

          {/* Згоди (R-05, R-06). Макета для них поки немає: зроблено в стилі форми */}
          <fieldset className="mt-6 flex w-full flex-col gap-2">
            <legend className="sr-only">Згоди</legend>
            <label className="flex items-start gap-2 text-xs text-black">
              <input
                type="checkbox"
                required
                checked={termsConsent}
                onChange={(e) => {
                  setTermsConsent(e.target.checked)
                  clearFieldError('terms_consent')
                }}
                aria-invalid={Boolean(fieldErrors.terms_consent)}
                className="mt-0.5"
              />
              <span>
                Я погоджуюся з{' '}
                {/* У новій вкладці, щоб не загубити заповнену форму */}
                <Link
                  to="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-main"
                >
                  умовами користування
                </Link>
                <RequiredMark />
                {fieldErrors.terms_consent && (
                  <FieldError className="block">
                    {fieldErrors.terms_consent}
                  </FieldError>
                )}
              </span>
            </label>
            <label className="flex items-start gap-2 text-xs text-black">
              <input
                type="checkbox"
                required
                checked={personalDataConsent}
                onChange={(e) => {
                  setPersonalDataConsent(e.target.checked)
                  clearFieldError('personal_data_consent')
                }}
                aria-invalid={Boolean(fieldErrors.personal_data_consent)}
                className="mt-0.5"
              />
              <span>
                Я даю згоду на обробку моїх персональних даних
                <RequiredMark />
                {fieldErrors.personal_data_consent && (
                  <FieldError className="block">
                    {fieldErrors.personal_data_consent}
                  </FieldError>
                )}
              </span>
            </label>
            {/* Лише для 14–17 років; документи не потрібні, достатньо відмітки */}
            {isMinor && (
              <label className="flex items-start gap-2 text-xs text-black">
                <input
                  type="checkbox"
                  required
                  checked={parentalConsent}
                  onChange={(e) => {
                    setParentalConsent(e.target.checked)
                    clearFieldError('parental_consent')
                  }}
                  aria-invalid={Boolean(fieldErrors.parental_consent)}
                  className="mt-0.5"
                />
                <span>
                  Я розумію, що мені ще немає {ADULT_AGE} років, і мої батьки
                  або опікуни згодні з моєю участю у волонтерських проєктах
                  <RequiredMark />
                  {fieldErrors.parental_consent && (
                    <FieldError className="block">
                      {fieldErrors.parental_consent}
                    </FieldError>
                  )}
                </span>
              </label>
            )}
          </fieldset>

          {/* Синя кнопка "Зареєструватись" за макетом Figma */}
          <button
            type="submit"
            disabled={
              isSubmitting ||
              Boolean(phoneError) ||
              isTooYoung ||
              cities.length === 0
            }
            className="mt-8 flex h-11 w-56 cursor-pointer items-center justify-center rounded-xl bg-main text-sm font-medium text-black shadow-[0px_3px_4px_0px_rgba(26,44,74,0.25)] transition-all hover:bg-main-hover active:scale-95 disabled:bg-gray-300 disabled:cursor-not-allowed"
          >
            {isSubmitting ? 'Збереження...' : 'Зареєструватись'}
          </button>
        </form>
      </div>

      {/* Нижня смужка з макета Figma */}
      <div className="h-14 w-full bg-[#DCECFF] border-t-2 border-info" />
    </div>
  )
}

export default RegistrationCompletePage
