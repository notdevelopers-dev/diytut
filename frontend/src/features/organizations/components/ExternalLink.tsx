import { displayUrl, isHttpUrl } from '@/features/organizations/links'

/**
 * Сайт чи соцмережа організації: адреса http(s) відкривається в новій вкладці без доступу
 * до цієї сторінки (noopener), а будь-яка інша показується лише текстом
 */
export const ExternalLink = ({
  url,
  label,
  className,
}: {
  url: string
  /** Для читачів екрана, напр. «Сайт організації» */
  label?: string
  className?: string
}) =>
  isHttpUrl(url) ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={url}
      aria-label={label ? `${label}: ${displayUrl(url)}` : undefined}
      className={className}
    >
      {displayUrl(url)}
    </a>
  ) : (
    <span title={url} className={className}>
      {url}
    </span>
  )
