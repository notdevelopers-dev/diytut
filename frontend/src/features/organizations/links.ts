/** Сайт і соцмережі організації (SCRUM-166): перевірка, як на бекенді */

/** Межі бекенду (MAX_URL_LENGTH, MAX_SOCIAL_LINKS) */
export const MAX_URL_LENGTH = 500
export const MAX_SOCIAL_LINKS = 5

/**
 * Попередня перевірка посилання, як на бекенді: абсолютна адреса http(s) з доменом. Повертає
 * текст помилки або null; порожнє значення — без помилки (поле необов'язкове)
 */
export const getUrlError = (raw: string): string | null => {
  const value = raw.trim()
  if (!value) return null
  if (value.length > MAX_URL_LENGTH)
    return `Не довше ${MAX_URL_LENGTH} символів`
  if (!/^https?:\/\//i.test(value))
    return 'Посилання має починатися з http:// або https://'
  try {
    const { hostname } = new URL(value)
    if (!hostname.includes('.') || /\s/.test(value))
      return 'Неправильне посилання'
  } catch {
    return 'Неправильне посилання'
  }
  return null
}

/** Непорожні посилання без повторів, у порядку введення (бекенд робить так само) */
export const cleanLinks = (links: string[]) => [
  ...new Set(links.map((link) => link.trim()).filter(Boolean)),
]

/** Чи є в посиланнях помилки попередньої перевірки */
export const hasLinkErrors = (website: string, links: string[]) =>
  Boolean(getUrlError(website)) || links.some((link) => getUrlError(link))
