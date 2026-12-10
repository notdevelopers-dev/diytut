import type { OrganizationFormField } from '@/features/organizations/organizationForm'

/**
 * Класи й id полів форми створення організації за макетом Figma: білі поля з блакитною
 * рамкою, жирний підпис над полем, «Необов'язково» праворуч, підказка чи помилка під полем
 */
export const formInputClass = (invalid = false) =>
  `h-11 w-full rounded-lg border bg-white px-3.5 text-sm text-black transition-colors placeholder:text-muted focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-main-faint ${
    invalid
      ? 'border-danger focus:border-danger focus:ring-danger/30'
      : 'border-main-border focus:border-main focus:ring-main/40'
  }`

export const formTextareaClass = (invalid = false) =>
  `${formInputClass(invalid)} h-auto min-h-28 resize-y py-2.5 leading-relaxed`

/**
 * Кнопки форми за макетом: заокруглені прямокутники, не «пігулки». Поки йде запит, кнопки
 * позначаються aria-disabled, а не disabled: інакше натиснута кнопка втрачає фокус
 */
export const formButtonClass = {
  primary:
    'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-main px-5 text-sm font-semibold text-black transition-colors hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
  secondary:
    'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-main-border bg-white px-4 text-sm font-semibold text-black transition-colors hover:bg-main-faint disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
  danger:
    'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium text-danger-strong transition-colors hover:bg-danger-bg disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
}

/** id підказки й помилки поля: їх читає aria-describedby */
export const fieldHintId = (id: string) => `${id}-hint`
export const fieldErrorId = (id: string) => `${id}-error`

/** aria-describedby поля: помилка, якщо є, і підказка */
export const fieldDescribedBy = (
  id: string,
  { error, hint }: { error?: string | null; hint?: unknown },
) =>
  [error ? fieldErrorId(id) : null, hint ? fieldHintId(id) : null]
    .filter(Boolean)
    .join(' ') || undefined

/** id полів посилань: на них переходить фокус після невдалої спроби */
export const WEBSITE_FIELD_ID = 'organization-website'
export const socialLinkFieldId = (index: number) =>
  `organization-social-${index}`

/** id полів форми за назвами полів запиту */
export const ORGANIZATION_FIELD_IDS: Record<
  Exclude<OrganizationFormField, 'social_links'>,
  string
> = {
  name: 'organization-name',
  city_id: 'organization-city',
  email: 'organization-email',
  phone: 'organization-phone',
  edrpou: 'organization-edrpou',
  description: 'organization-description',
  website: WEBSITE_FIELD_ID,
  avatar: 'organization-avatar',
}

/** id поля з помилкою; для соцмереж — поле посилання з номером linkIndex */
export const fieldElementId = (field: OrganizationFormField, linkIndex = 0) =>
  field === 'social_links'
    ? socialLinkFieldId(linkIndex)
    : ORGANIZATION_FIELD_IDS[field]
