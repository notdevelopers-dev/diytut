import { useEffect, useRef } from 'react'
import { Link2, Plus, X } from 'lucide-react'
import {
  getUrlError,
  MAX_SOCIAL_LINKS,
  MAX_URL_LENGTH,
} from '@/features/organizations/links'
import {
  FieldMessage,
  FormField,
  OptionalMark,
} from './OrganizationFormControls'
import {
  WEBSITE_FIELD_ID,
  fieldDescribedBy,
  fieldErrorId,
  fieldHintId,
  formButtonClass,
  formInputClass,
  socialLinkFieldId,
} from './organizationFormStyles'

const SOCIAL_FIELD_ID = 'organization-social'

const LinkIcon = () => (
  <Link2
    aria-hidden="true"
    className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-strong"
  />
)

/**
 * «Посилання» форми створення організації за макетом Figma: сайт і до п'яти соцмереж з
 * іконкою посилання в полі. Необов'язкові, але допомагають адміністратору перевірити
 * організацію й показуються на її публічній сторінці. Сторінка редагування поки має свій
 * вигляд (OrganizationLinksFields)
 */
export const OrganizationLinksSection = ({
  website,
  onWebsiteChange,
  onWebsiteBlur,
  websiteError,
  links,
  onLinksChange,
  onLinkBlur,
  showLinkErrors,
  linksError,
  disabled = false,
}: {
  website: string
  onWebsiteChange: (value: string) => void
  onWebsiteBlur: () => void
  /** Помилка сайту, яку вже час показати (після виходу з поля чи спроби надіслати) */
  websiteError?: string | null
  links: string[]
  onLinksChange: (links: string[]) => void
  onLinkBlur: () => void
  /** Чи показувати помилки окремих посилань: після виходу з поля чи спроби надіслати */
  showLinkErrors: boolean
  /** Помилка списку загалом від бекенду (напр., забагато посилань) */
  linksError?: string | null
  disabled?: boolean
}) => {
  // Порожнє поле для першого посилання є завжди
  const shown = links.length > 0 ? links : ['']
  // Після додавання чи видалення фокус переходить на відповідне поле, а не губиться
  // (після рендеру, коли поле вже є в DOM)
  const focusIndex = useRef<number | null>(null)

  useEffect(() => {
    if (focusIndex.current === null) return
    document.getElementById(socialLinkFieldId(focusIndex.current))?.focus()
    focusIndex.current = null
  })

  const setLink = (index: number, value: string) =>
    onLinksChange(shown.map((link, i) => (i === index ? value : link)))

  const removeLink = (index: number) => {
    onLinksChange(shown.filter((_, i) => i !== index))
    focusIndex.current = Math.max(0, index - 1)
  }

  const addLink = () => {
    onLinksChange([...shown, ''])
    focusIndex.current = shown.length
  }

  const socialHint = `Додавайте посилання на публічні профілі організації: Facebook, Instagram, Telegram тощо. До ${MAX_SOCIAL_LINKS} посилань.`

  return (
    <section
      aria-labelledby="organization-links-title"
      className="flex flex-col gap-4 border-t border-main-light pt-5"
    >
      <h3
        id="organization-links-title"
        className="text-lg font-bold text-black"
      >
        Посилання
      </h3>

      <FormField
        id={WEBSITE_FIELD_ID}
        label="Вебсайт"
        optional
        error={websiteError}
      >
        <div className="relative">
          <LinkIcon />
          <input
            id={WEBSITE_FIELD_ID}
            type="url"
            inputMode="url"
            value={website}
            onChange={(e) => onWebsiteChange(e.target.value)}
            onBlur={onWebsiteBlur}
            disabled={disabled}
            placeholder="https://example.com"
            maxLength={MAX_URL_LENGTH}
            aria-invalid={Boolean(websiteError) || undefined}
            aria-describedby={fieldDescribedBy(WEBSITE_FIELD_ID, {
              error: websiteError,
            })}
            className={`${formInputClass(Boolean(websiteError))} pl-10`}
          />
        </div>
      </FormField>

      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <legend className="text-sm font-semibold text-black">
            Соціальні посилання
          </legend>
          <OptionalMark />
        </div>
        <div className="flex flex-col gap-2">
          {shown.map((link, index) => {
            const id = socialLinkFieldId(index)
            const error = showLinkErrors ? getUrlError(link) : null
            return (
              <div key={index} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <LinkIcon />
                    <input
                      id={id}
                      type="url"
                      inputMode="url"
                      value={link}
                      onChange={(e) => setLink(index, e.target.value)}
                      onBlur={onLinkBlur}
                      disabled={disabled}
                      placeholder="https://facebook.com/…"
                      maxLength={MAX_URL_LENGTH}
                      aria-label={`Соціальне посилання ${index + 1}`}
                      aria-invalid={Boolean(error) || undefined}
                      aria-describedby={[
                        error ? fieldErrorId(id) : null,
                        linksError ? fieldErrorId(SOCIAL_FIELD_ID) : null,
                        fieldHintId(SOCIAL_FIELD_ID),
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      className={`${formInputClass(Boolean(error))} pl-10`}
                    />
                  </div>
                  {(shown.length > 1 || link) && (
                    <button
                      type="button"
                      onClick={() => removeLink(index)}
                      disabled={disabled}
                      aria-label={`Прибрати соціальне посилання ${index + 1}`}
                      className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-main-border bg-white text-black transition-colors hover:bg-main-faint disabled:cursor-not-allowed"
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  )}
                </div>
                {error && (
                  <p
                    id={fieldErrorId(id)}
                    className="text-xs text-danger-strong"
                  >
                    {error}
                  </p>
                )}
              </div>
            )
          })}
        </div>
        <FieldMessage
          id={SOCIAL_FIELD_ID}
          error={linksError}
          hint={socialHint}
        />
      </fieldset>

      {shown.length < MAX_SOCIAL_LINKS && (
        <button
          type="button"
          onClick={addLink}
          disabled={disabled}
          className={`${formButtonClass.secondary} w-fit`}
        >
          <Plus aria-hidden="true" className="size-4" />
          Додати посилання
        </button>
      )}
    </section>
  )
}
