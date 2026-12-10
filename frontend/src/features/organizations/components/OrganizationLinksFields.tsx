import { X } from 'lucide-react'
import { FieldError, FieldLabel } from '@/components/ui/Typography'
import { inputClass } from '@/components/ui/formStyles'
import {
  getUrlError,
  MAX_SOCIAL_LINKS,
  MAX_URL_LENGTH,
} from '@/features/organizations/links'

/**
 * Сайт і соцмережі організації (SCRUM-166): необов'язкові, але допомагають адміністратору
 * перевірити організацію й показуються на її публічній сторінці.
 */
export const OrganizationLinksFields = ({
  website,
  onWebsiteChange,
  links,
  onLinksChange,
  errors,
  disabled = false,
}: {
  website: string
  onWebsiteChange: (value: string) => void
  links: string[]
  onLinksChange: (links: string[]) => void
  /** Помилки з бекенду або попередньої перевірки */
  errors: { website?: string | null; social_links?: string | null }
  disabled?: boolean
}) => {
  const websiteError = errors.website ?? getUrlError(website)
  // Порожнє поле для першого посилання є завжди
  const shown = links.length > 0 ? links : ['']
  const setLink = (index: number, value: string) =>
    onLinksChange(shown.map((link, i) => (i === index ? value : link)))
  const removeLink = (index: number) =>
    onLinksChange(shown.filter((_, i) => i !== index))

  return (
    <>
      <div className="flex flex-col gap-1">
        <FieldLabel>Сайт</FieldLabel>
        <input
          type="url"
          inputMode="url"
          value={website}
          onChange={(e) => onWebsiteChange(e.target.value)}
          disabled={disabled}
          placeholder="https://"
          maxLength={MAX_URL_LENGTH}
          aria-invalid={Boolean(websiteError)}
          className={inputClass('md', Boolean(websiteError))}
        />
        {websiteError ? (
          <FieldError>{websiteError}</FieldError>
        ) : (
          <span className="text-[10px] text-gray-500">
            Необов’язково. Допомагає адміністратору швидше перевірити
            організацію
          </span>
        )}
      </div>

      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-xs font-medium text-black">
          Соцмережі
        </legend>
        <div className="flex flex-col gap-2">
          {shown.map((link, index) => {
            const linkError = getUrlError(link)
            return (
              <div key={index} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    inputMode="url"
                    value={link}
                    onChange={(e) => setLink(index, e.target.value)}
                    disabled={disabled}
                    placeholder="https://facebook.com/…"
                    maxLength={MAX_URL_LENGTH}
                    aria-label={`Соцмережа ${index + 1}`}
                    aria-invalid={Boolean(linkError)}
                    className={inputClass('md', Boolean(linkError))}
                  />
                  {(shown.length > 1 || link) && (
                    <button
                      type="button"
                      onClick={() => removeLink(index)}
                      disabled={disabled}
                      aria-label={`Прибрати соцмережу ${index + 1}`}
                      className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border border-main bg-white text-sm text-black hover:bg-[#F3F8FF]"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                {linkError && <FieldError>{linkError}</FieldError>}
              </div>
            )
          })}
        </div>
        {shown.length < MAX_SOCIAL_LINKS && (
          <button
            type="button"
            onClick={() => onLinksChange([...shown, ''])}
            disabled={disabled}
            className="w-fit cursor-pointer text-xs text-black underline disabled:cursor-not-allowed"
          >
            + Додати посилання
          </button>
        )}
        {errors.social_links ? (
          <FieldError>{errors.social_links}</FieldError>
        ) : (
          <span className="text-[10px] text-gray-500">
            Необов’язково, до {MAX_SOCIAL_LINKS} посилань: Facebook, Instagram,
            Telegram тощо
          </span>
        )}
      </fieldset>
    </>
  )
}
