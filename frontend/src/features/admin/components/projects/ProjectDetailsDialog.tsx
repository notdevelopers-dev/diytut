import React, { useId } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { useCities } from '@/features/cities/hooks'
import { useCategories } from '@/features/projects/hooks'
import { EXPERIENCE_LABELS, formatWorkHours } from '@/features/projects/utils'
import { formatDateTime } from '../../format'
import {
  isPubliclyVisible,
  ORG_STATUS_NOTES,
  PROJECT_STATUS_STYLES,
} from '../../statuses'
import type { AdminProject, ProjectDecision } from '../../types'
import { AdminModal } from '../AdminModal'
import { ProjectActions } from './ProjectActions'
import { ProjectCover } from './ProjectCover'

/** Вимоги до волонтера: «18+, рівень від «Аматор»» або «Немає» */
const requirementsText = (project: AdminProject) =>
  [
    project.is_adult_only ? '18+' : null,
    project.experience_level === 'novice'
      ? null
      : `рівень від «${EXPERIENCE_LABELS[project.experience_level]}»`,
  ]
    .filter(Boolean)
    .join(', ') || 'Немає'

/**
 * Усе, що організація вказала в проєкті: адміністратор бачить і непублічні проєкти, яких
 * на публічній сторінці для нього немає. Довідники сфер і міст кешуються назавжди, тож
 * вікно додає щонайбільше два запити за сесію
 */
export const ProjectDetailsDialog = ({
  project,
  isSaving,
  onDecide,
  onClose,
}: {
  project: AdminProject
  isSaving: boolean
  onDecide: (kind: ProjectDecision) => void
  onClose: () => void
}) => {
  const id = useId()
  const { data: categories } = useCategories()
  const { cities } = useCities()

  const categoryNames = project.categories.map(
    (key) => categories?.find((item) => item.key === key)?.name ?? key,
  )
  const city = cities.find((item) => item.id === project.city_id)?.name
  const place = project.is_online
    ? 'Онлайн'
    : [city, project.address].filter(Boolean).join(', ') || '—'
  const orgNote = ORG_STATUS_NOTES[project.organization.status]

  const rows: { label: string; value: React.ReactNode }[] = [
    {
      label: 'Організація',
      value: orgNote
        ? `${project.organization.name} (${orgNote.toLowerCase()})`
        : project.organization.name,
    },
    { label: 'Статус', value: PROJECT_STATUS_STYLES[project.status].label },
    ...(project.hidden_reason
      ? [{ label: 'Причина приховування', value: project.hidden_reason }]
      : []),
    { label: 'Початок', value: formatDateTime(project.starts_at) },
    { label: 'Кінець', value: formatDateTime(project.ends_at) },
    { label: 'Місце', value: place },
    { label: 'Місць', value: project.capacity ?? '—' },
    {
      label: 'Години',
      value: formatWorkHours(project.volunteer_hours) ?? '—',
    },
    { label: 'Вимоги', value: requirementsText(project) },
    {
      label: 'Сфери',
      value: categoryNames.length > 0 ? categoryNames.join(', ') : '—',
    },
    {
      label: 'Хештеги',
      value:
        project.tags.length > 0
          ? project.tags.map((tag) => `#${tag}`).join(' ')
          : '—',
    },
    { label: 'Створено', value: formatDateTime(project.created_at) },
    { label: 'Опубліковано', value: formatDateTime(project.published_at) },
  ]

  return (
    <AdminModal
      labelledBy={`${id}-title`}
      onClose={onClose}
      className="flex max-w-lg flex-col gap-4"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id={`${id}-title`} className="text-lg font-medium">
          {project.title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрити"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-main-light"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <ProjectCover project={project} size="lg" />

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {rows.map((row) => (
          <React.Fragment key={row.label}>
            <dt className="text-muted-strong">{row.label}:</dt>
            <dd className="min-w-0 break-words whitespace-pre-line">
              {row.value}
            </dd>
          </React.Fragment>
        ))}
      </dl>

      <div>
        <div className="mb-1 text-sm text-muted-strong">Опис</div>
        <p className="text-sm break-words whitespace-pre-line">
          {project.description || '—'}
        </p>
      </div>

      {isPubliclyVisible(project) && (
        <Link
          to={`/projects/${project.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm font-bold text-primary hover:underline"
        >
          Відкрити сторінку проєкту
        </Link>
      )}

      <div className="border-t border-main-light pt-4">
        <ProjectActions
          project={project}
          isSaving={isSaving}
          onDecide={onDecide}
        />
      </div>
    </AdminModal>
  )
}
