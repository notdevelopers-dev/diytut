import { Link } from 'react-router-dom'
import type { OrganizationDraft } from '@/features/organizations/api'
import {
  formatDraftSavedAt,
  organizationDraftPath,
} from '@/features/organizations/organizationForm'

/**
 * Чернетка в списку: назва-посилання на форму й коли її збережено. Спільна для профілю
 * («Мої організації») і плашки над порожньою формою
 */
export const OrganizationDraftItem = ({
  draft,
  mutedClassName = 'text-muted-strong',
}: {
  draft: OrganizationDraft
  /** Колір другого рядка: на кремовому тлі потрібен темніший */
  mutedClassName?: string
}) => (
  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
    <Link
      to={organizationDraftPath(draft.id)}
      className="font-medium break-words text-black underline-offset-2 hover:text-main hover:underline"
    >
      {draft.name}
    </Link>
    <span className={`text-xs ${mutedClassName}`}>
      Збережено {formatDraftSavedAt(draft.updated_at)}
    </span>
  </div>
)
