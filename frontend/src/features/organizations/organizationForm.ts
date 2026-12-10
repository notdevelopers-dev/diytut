/**
 * Форма організації (створення й редагування): значення, тіла запитів і перевірка, як на
 * бекенді. Одна перевірка на кілька випадків: чернетці потрібна лише назва, подачі — усі
 * обов'язкові поля, редагуванню — те саме, крім опису. Формат заповненого перевіряється
 * однаково (бекенд теж перевіряє його вже в чернетці)
 */
import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import { PHONE_PREFIX, isValidPhone } from '@/lib/phone'
import type { OrgAvatar } from '@/types/organization'
import type {
  MyOrganization,
  OrganizationDraft,
  OrganizationDraftPayload,
  OrganizationPayload,
  OrganizationUpdatePayload,
} from './api'
import { cleanLinks, getUrlError } from './links'

export interface OrganizationFormValues {
  name: string
  email: string
  /** Завжди з префіксом +380; лише префікс — телефон не вказано */
  phone: string
  cityId: number | ''
  edrpou: string
  description: string
  website: string
  socialLinks: string[]
  avatar: OrgAvatar
}

/** Поля форми під тими самими назвами, що й у запиті: так помилки бекенду лягають на поля */
export type OrganizationFormField =
  | 'name'
  | 'email'
  | 'phone'
  | 'city_id'
  | 'edrpou'
  | 'description'
  | 'website'
  | 'social_links'
  | 'avatar'

/** Порядок полів у формі: фокус після невдалої спроби йде на перше поле з помилкою */
export const ORGANIZATION_FORM_FIELDS: readonly OrganizationFormField[] = [
  'avatar',
  'name',
  'city_id',
  'email',
  'phone',
  'edrpou',
  'description',
  'website',
  'social_links',
]

export type OrganizationFormErrors = Partial<
  Record<OrganizationFormField, string>
>

/** Межі бекенду (OrganizationName, Description) */
export const MAX_ORGANIZATION_NAME_LENGTH = 200
export const MAX_ORGANIZATION_DESCRIPTION_LENGTH = 2000
const MIN_ORGANIZATION_NAME_LENGTH = 2
const EDRPOU_LENGTH = 8
// Та сама перевірка, що _check_email на бекенді
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export const EMPTY_ORGANIZATION_FORM: OrganizationFormValues = {
  name: '',
  email: '',
  phone: PHONE_PREFIX,
  cityId: '',
  edrpou: '',
  description: '',
  website: '',
  socialLinks: [],
  // Іконка організації з макета, як і на бекенді без вибору
  avatar: 'truck',
}

export const draftToFormValues = (
  draft: OrganizationDraft,
): OrganizationFormValues => ({
  name: draft.name,
  email: draft.email ?? '',
  phone: draft.phone ?? PHONE_PREFIX,
  cityId: draft.city_id ?? '',
  edrpou: draft.edrpou ?? '',
  description: draft.description ?? '',
  website: draft.website ?? '',
  socialLinks: draft.social_links,
  avatar: draft.avatar,
})

/** Дані наявної організації у формі редагування */
export const organizationToFormValues = (
  organization: MyOrganization,
): OrganizationFormValues => ({
  name: organization.name,
  email: organization.email,
  phone: organization.phone,
  cityId: organization.city_id,
  edrpou: organization.edrpou ?? '',
  description: organization.description ?? '',
  website: organization.website ?? '',
  socialLinks: organization.social_links,
  avatar: organization.avatar,
})

const textOrNull = (value: string) => value.trim() || null

/** Тіло збереження чернетки: незаповнене — null */
export const toDraftPayload = (
  values: OrganizationFormValues,
): OrganizationDraftPayload => ({
  name: values.name.trim(),
  email: textOrNull(values.email)?.toLowerCase() ?? null,
  phone: values.phone === PHONE_PREFIX ? null : values.phone,
  city_id: values.cityId === '' ? null : values.cityId,
  description: textOrNull(values.description),
  edrpou: textOrNull(values.edrpou),
  website: textOrNull(values.website),
  social_links: cleanLinks(values.socialLinks),
  avatar: values.avatar,
})

/** Тіло POST /organizations; викликати лише після перевірки в режимі 'submit' */
export const toOrganizationPayload = (
  values: OrganizationFormValues,
): OrganizationPayload => ({
  name: values.name.trim(),
  email: values.email.trim().toLowerCase(),
  phone: values.phone,
  city_id: Number(values.cityId),
  description: values.description.trim(),
  edrpou: textOrNull(values.edrpou),
  website: textOrNull(values.website),
  social_links: cleanLinks(values.socialLinks),
  avatar: values.avatar,
})

/**
 * Тіло PATCH /organizations/me; викликати лише після перевірки в режимі 'edit'. Назву й
 * ЄДРПОУ перевіряє адміністратор: їх надсилаємо лише в відхиленої організації
 * (`withReviewedFields`), інакше бекенд відповість field_locked. Порожні опис і сайт
 * бекенд зберігає як null, тобто їх можна прибрати
 */
export const toOrganizationUpdatePayload = (
  values: OrganizationFormValues,
  withReviewedFields: boolean,
): OrganizationUpdatePayload => ({
  ...(withReviewedFields
    ? { name: values.name.trim(), edrpou: textOrNull(values.edrpou) }
    : {}),
  email: values.email.trim().toLowerCase(),
  phone: values.phone,
  city_id: Number(values.cityId),
  description: textOrNull(values.description),
  website: textOrNull(values.website),
  social_links: cleanLinks(values.socialLinks),
  // Аватарку адміністратор не перевіряє: її можна змінити в будь-якому статусі
  avatar: values.avatar,
})

/**
 * Чи змінилися дані відносно збережених: порівнюємо тіла запиту, тож пробіли по краях чи
 * порожній рядок посилання змінами не вважаються
 */
export const formSnapshot = (values: OrganizationFormValues) =>
  JSON.stringify(toDraftPayload(values))

/** Дія з формою створення: зберегти чернетку чи надіслати заявку */
export type OrganizationFormAction = 'draft' | 'submit'

/** Що перевіряти: дія створення, збереження змін ('edit') чи лише формат ('format') */
export type OrganizationValidationMode = OrganizationFormAction | 'edit'

/**
 * Помилки форми. 'format' — лише формат заповненого (до першої спроби), 'draft' — ще й
 * назва, 'edit' — ще місто, пошта й телефон, 'submit' — ще й опис (опис бекенд не вимагає,
 * але без нього адміністратору нема що перевіряти; у наявної організації його може не
 * бути). Помилки окремих соцмереж показує сам список посилань (firstInvalidLinkIndex)
 */
export const validateOrganizationForm = (
  values: OrganizationFormValues,
  mode: OrganizationValidationMode | 'format',
): OrganizationFormErrors => {
  const errors: OrganizationFormErrors = {}
  const required = mode === 'submit' || mode === 'edit'

  const name = values.name.trim()
  if (!name) {
    if (mode === 'draft') errors.name = 'Вкажіть назву, щоб зберегти чернетку'
    if (required) errors.name = 'Вкажіть назву організації'
  } else if (name.length < MIN_ORGANIZATION_NAME_LENGTH) {
    errors.name = `Назва має містити щонайменше ${MIN_ORGANIZATION_NAME_LENGTH} символи`
  }

  if (required && values.cityId === '')
    errors.city_id = 'Оберіть місто зі списку'

  const email = values.email.trim()
  if (email) {
    if (!EMAIL_PATTERN.test(email))
      errors.email = 'Введіть адресу у форматі name@example.com'
  } else if (required) {
    errors.email = 'Вкажіть електронну пошту організації'
  }

  if (values.phone !== PHONE_PREFIX) {
    if (!isValidPhone(values.phone))
      errors.phone = 'Введіть номер у форматі +380XXXXXXXXX'
  } else if (required) {
    errors.phone = 'Вкажіть телефон організації'
  }

  if (values.edrpou && values.edrpou.length !== EDRPOU_LENGTH)
    errors.edrpou = `Код ЄДРПОУ має складатися з ${EDRPOU_LENGTH} цифр`

  if (mode === 'submit' && !values.description.trim())
    errors.description = 'Опишіть, чим займається організація'

  const websiteError = getUrlError(values.website)
  if (websiteError) errors.website = websiteError

  return errors
}

/** Номер першої соцмережі з помилкою або -1 */
export const firstInvalidLinkIndex = (values: OrganizationFormValues) =>
  values.socialLinks.findIndex((link) => getUrlError(link))

const savedAtFormat = new Intl.DateTimeFormat('uk-UA', {
  timeZone: KYIV_TIME_ZONE,
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
})

/** «9 грудня о 14:32» за київським часом */
export const formatDraftSavedAt = (iso: string) =>
  savedAtFormat.format(new Date(iso))

/** Адреса форми зі збереженою чернеткою */
export const organizationDraftPath = (draftId: number) =>
  `/organization/create?draft=${draftId}`
