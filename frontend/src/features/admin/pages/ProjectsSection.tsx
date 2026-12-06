import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ImageOff, X } from 'lucide-react'
import { useCities } from '@/features/cities/hooks'
import { useCategories } from '@/features/projects/hooks'
import { EXPERIENCE_LABELS, formatWorkHours } from '@/features/projects/utils'
import { useDebounce } from '@/hooks/useDebounce'
import { getApiErrorMessage } from '@/lib/errors'
import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import type { OrgStatus } from '@/types/common'
import { ReasonDialog } from '../components/ReasonDialog'
import {
  SearchField,
  StatusTabs,
  TablePagination,
  TableStateRow,
} from '../components/TableControls'
import {
  useAdminProjects,
  useDeleteProject,
  useHideProject,
  useRemoveProjectPhoto,
  useUnhideProject,
} from '../hooks'
import type { AdminProject, AdminProjectStatus } from '../types'

const PAGE_SIZE = 10
const COLUMNS = 5

const STATUS_STYLES: Record<
  AdminProjectStatus,
  { label: string; className: string }
> = {
  draft: { label: 'Чернетка', className: 'bg-[#DCECFF] text-black' },
  published: { label: 'Опубліковано', className: 'bg-[#B5F291] text-black' },
  completed: { label: 'Завершено', className: 'bg-[#79B7FF] text-black' },
  cancelled: { label: 'Скасовано', className: 'bg-[#8B99AA] text-white' },
  hidden: { label: 'Приховано', className: 'bg-[#E14848] text-white' },
}

const STATUS_TABS: readonly {
  value: AdminProjectStatus | undefined
  label: string
}[] = [
  { value: undefined, label: 'Усі' },
  { value: 'published', label: 'Опубліковані' },
  { value: 'hidden', label: 'Приховані' },
  { value: 'draft', label: 'Чернетки' },
  { value: 'completed', label: 'Завершені' },
  { value: 'cancelled', label: 'Скасовані' },
]

/** Статус організації проєкту, якщо вона не схвалена: тоді проєкт не видно публічно */
const ORG_STATUS_NOTES: Partial<Record<OrgStatus, string>> = {
  pending: 'Організація на розгляді',
  rejected: 'Організацію відхилено',
  blocked: 'Організацію заблоковано',
}

// Події відбуваються в Україні: час показуємо за київським, як і решта сайту
const formatDateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('uk-UA', {
        timeZone: KYIV_TIME_ZONE,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'

/**
 * Публічну сторінку проєкту бекенд віддає лише опублікованому чи завершеному проєкту
 * схваленої організації; інакше адміністратор отримав би 404
 */
const isPubliclyVisible = (project: AdminProject) =>
  (project.status === 'published' || project.status === 'completed') &&
  project.organization.status === 'approved'

/** Текст помилки рішення щодо проєкту; 409 — статус уже змінився */
const moderationErrorText = (error: unknown) =>
  getApiErrorMessage(error, 'Не вдалося зберегти рішення. Спробуйте ще раз.', {
    messages: {
      project_not_hideable:
        'Приховати можна лише опублікований проєкт. Список оновлено.',
      project_not_hidden: 'Проєкт уже повернено. Список оновлено.',
      project_not_found: 'Проєкт уже видалено. Список оновлено.',
    },
    fields: { reason: 'Причина' },
  })

/** Рішення, що потребує вікна з причиною */
type PendingDecision = {
  kind: 'hide' | 'unhide' | 'delete' | 'photo'
  project: AdminProject
}

/** Модерація проєктів: приховування, повернення, видалення фото й проєкту (задачі 510, 311) */
export const ProjectsSection: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('')
  const [status, setStatus] = useState<AdminProjectStatus | undefined>(
    undefined,
  )
  const [organization, setOrganization] = useState<
    AdminProject['organization'] | null
  >(null)
  const [page, setPage] = useState(1)

  const [viewing, setViewing] = useState<AdminProject | null>(null)
  const [decision, setDecision] = useState<PendingDecision | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)

  const { data, isPending, isError, isPlaceholderData, refetch } =
    useAdminProjects({
      status,
      organization_id: organization?.id,
      // Запит іде, коли користувач перестав друкувати, а не на кожну літеру
      search: useDebounce(searchQuery.trim(), 400) || undefined,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    })
  const pageItems = data?.items ?? []
  const total = data?.total ?? 0

  const hide = useHideProject()
  const unhide = useUnhideProject()
  const remove = useDeleteProject()
  const removePhoto = useRemoveProjectPhoto()
  const isSaving =
    hide.isPending ||
    unhide.isPending ||
    remove.isPending ||
    removePhoto.isPending

  const openDecision = (
    kind: PendingDecision['kind'],
    project: AdminProject,
  ) => {
    setDialogError(null)
    setViewing(null)
    setDecision({ kind, project })
  }

  const closeDecision = () => {
    setDecision(null)
    setDialogError(null)
  }

  const submitDecision = async (reason: string) => {
    if (!decision) return
    const { kind, project } = decision
    setDialogError(null)
    try {
      if (kind === 'hide') {
        await hide.mutateAsync({ id: project.id, body: { reason } })
      } else if (kind === 'unhide') {
        await unhide.mutateAsync({
          id: project.id,
          body: { reason: reason || null },
        })
      } else if (kind === 'delete') {
        await remove.mutateAsync({ id: project.id, body: { reason } })
      } else {
        await removePhoto.mutateAsync({ id: project.id, body: { reason } })
      }
      closeDecision()
      // Видалений проєкт зникає зі списку, а прихований чи повернений — зі списку,
      // відфільтрованого за статусом. Якщо рядок був останнім на сторінці, переходимо
      // на попередню, щоб не лишитися на порожній
      const removesRow =
        kind === 'delete' || (kind !== 'photo' && status !== undefined)
      if (removesRow && pageItems.length === 1 && page > 1) setPage(page - 1)
    } catch (error: unknown) {
      setDialogError(moderationErrorText(error))
    }
  }

  const resetPage = () => setPage(1)

  return (
    <div>
      <h1 className="mb-6 inline-block rounded-lg bg-[#F1D387] px-4 py-2 text-xl font-bold shadow-sm">
        Проєкти
      </h1>

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchField
          value={searchQuery}
          placeholder="Пошук за назвою проєкту"
          onChange={(value) => {
            setSearchQuery(value)
            resetPage()
          }}
        />
        <StatusTabs
          options={STATUS_TABS}
          value={status}
          label="Статус проєкту"
          onChange={(value) => {
            setStatus(value)
            resetPage()
          }}
        />
      </div>

      {organization && (
        <div className="mb-4 flex items-center gap-2 text-sm">
          <span className="text-[#8B99AA]">Організація:</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#79B7FF] bg-[#DCECFF] py-0.5 pr-1 pl-3 font-bold">
            {organization.name}
            <button
              type="button"
              onClick={() => {
                setOrganization(null)
                resetPage()
              }}
              aria-label="Показати проєкти всіх організацій"
              className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-[#79B7FF]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-[#79B7FF] bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="bg-[#F1D387]/60 text-xs font-bold">
              <th className="px-4 py-3">Проєкт</th>
              <th className="px-4 py-3">Організація</th>
              <th className="px-4 py-3">Початок події</th>
              <th className="px-4 py-3">Статус</th>
              <th className="px-4 py-3">Дії</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCECFF]">
            {isPending && (
              <TableStateRow colSpan={COLUMNS}>Завантаження...</TableStateRow>
            )}
            {isError && !data && (
              <TableStateRow colSpan={COLUMNS} tone="error">
                Не вдалося завантажити проєкти.{' '}
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="underline"
                >
                  Спробувати ще раз
                </button>
              </TableStateRow>
            )}
            {data && pageItems.length === 0 && (
              <TableStateRow colSpan={COLUMNS}>
                Проєктів не знайдено
              </TableStateRow>
            )}
            {pageItems.map((project) => {
              const orgNote = ORG_STATUS_NOTES[project.organization.status]
              return (
                <tr
                  key={project.id}
                  className="align-top transition hover:bg-[#F7FBFF]"
                >
                  <td className="px-4 py-3">
                    <div className="flex min-w-48 items-start gap-3">
                      <ProjectCover project={project} size="sm" />
                      <div className="min-w-0">
                        {isPubliclyVisible(project) ? (
                          <Link
                            to={`/projects/${project.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-bold hover:underline"
                          >
                            {project.title}
                          </Link>
                        ) : (
                          <span className="font-bold">{project.title}</span>
                        )}
                        <div className="text-xs text-[#8B99AA]">
                          Створено {formatDateTime(project.created_at)}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setOrganization(project.organization)
                        resetPage()
                      }}
                      title="Показати лише проєкти цієї організації"
                      className="text-left font-bold hover:underline"
                    >
                      {project.organization.name}
                    </button>
                    {orgNote && <div className="text-[#E14848]">{orgNote}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    {formatDateTime(project.starts_at)}
                  </td>
                  <td className="max-w-56 px-4 py-3">
                    <span
                      className={`inline-block rounded-md px-3 py-1 text-xs font-bold ${STATUS_STYLES[project.status].className}`}
                    >
                      {STATUS_STYLES[project.status].label}
                    </span>
                    {project.hidden_reason && (
                      <p
                        title={project.hidden_reason}
                        className="mt-1 line-clamp-2 text-xs text-[#8B99AA]"
                      >
                        {project.hidden_reason}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <ProjectActions
                      project={project}
                      isSaving={isSaving}
                      onView={() => setViewing(project)}
                      onDecide={(kind) => openDecision(kind, project)}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <TablePagination
          page={page}
          pageSize={PAGE_SIZE}
          itemsCount={pageItems.length}
          total={total}
          isPlaceholderData={isPlaceholderData}
          onPageChange={setPage}
        />
      </div>

      {viewing && (
        <ProjectDetailsDialog
          project={viewing}
          isSaving={isSaving}
          onDecide={(kind) => openDecision(kind, viewing)}
          onClose={() => setViewing(null)}
        />
      )}

      {decision?.kind === 'hide' && (
        <ReasonDialog
          title="Приховати проєкт"
          reasonLabel="Причина приховування"
          required
          confirmLabel="Приховати"
          pendingLabel="Приховуємо..."
          isPending={hide.isPending}
          error={dialogError}
          onConfirm={(reason) => void submitDecision(reason)}
          onCancel={closeDecision}
        >
          <p>
            <b>{decision.project.title}</b> зникне з каталогу й сторінки
            організації, а організація не зможе його змінювати, доки ви його не
            повернете.
          </p>
          <p>
            Причину отримають учасники організації, що керують проєктами.
            Волонтерів із заявками сповіщення не прийде.
          </p>
        </ReasonDialog>
      )}

      {decision?.kind === 'unhide' && (
        <ReasonDialog
          title="Повернути проєкт"
          reasonLabel="Коментар для організації"
          required={false}
          tone="primary"
          confirmLabel="Повернути"
          pendingLabel="Повертаємо..."
          isPending={unhide.isPending}
          error={dialogError}
          onConfirm={(reason) => void submitDecision(reason)}
          onCancel={closeDecision}
        >
          <p>
            <b>{decision.project.title}</b> знову стане опублікованим і
            з’явиться в каталозі.
          </p>
        </ReasonDialog>
      )}

      {decision?.kind === 'photo' && (
        <ReasonDialog
          title="Видалити фото проєкту"
          reasonLabel="Причина"
          required
          confirmLabel="Видалити фото"
          pendingLabel="Видаляємо..."
          isPending={removePhoto.isPending}
          error={dialogError}
          onConfirm={(reason) => void submitDecision(reason)}
          onCancel={closeDecision}
        >
          <p>
            Обкладинку проєкту <b>{decision.project.title}</b> буде видалено
            назавжди. Сам проєкт не зміниться.
          </p>
          <p>
            Причину отримають учасники організації, що керують проєктами.
            Cloudflare може віддавати старе фото ще до доби.
          </p>
        </ReasonDialog>
      )}

      {decision?.kind === 'delete' && (
        <ReasonDialog
          title="Видалити проєкт назавжди"
          reasonLabel="Причина видалення"
          required
          confirmLabel="Видалити назавжди"
          pendingLabel="Видаляємо..."
          isPending={remove.isPending}
          error={dialogError}
          onConfirm={(reason) => void submitDecision(reason)}
          onCancel={closeDecision}
        >
          <p>
            <b>{decision.project.title}</b> буде видалено разом із заявками,
            участю й відгуками. Години, нараховані за нього, зникнуть із балансу
            волонтерів, а їхній рівень може знизитися. Скасувати це не можна.
          </p>
          <p>
            Організація й волонтери із заявками чи участю отримають сповіщення з
            причиною. Для спірних випадків краще приховати проєкт.
          </p>
        </ReasonDialog>
      )}
    </div>
  )
}

/** Мініатюра чи прев’ю обкладинки; фото роздає nginx з /media/, поза лімітом API */
const ProjectCover = ({
  project,
  size,
}: {
  project: AdminProject
  size: 'sm' | 'lg'
}) => {
  const box = size === 'sm' ? 'h-12 w-12' : 'h-48 w-full'
  if (!project.cover_url) {
    return (
      <div
        className={`${box} flex shrink-0 items-center justify-center rounded-md bg-[#DCECFF] text-[#8B99AA]`}
        title="Без фото"
      >
        <ImageOff className="h-5 w-5" aria-hidden="true" />
        <span className="sr-only">Без фото</span>
      </div>
    )
  }
  return (
    <a
      href={project.cover_url}
      target="_blank"
      rel="noopener noreferrer"
      title="Відкрити фото"
      className={`${box} block shrink-0 overflow-hidden rounded-md bg-[#DCECFF]`}
    >
      <img
        src={project.cover_url}
        alt={`Обкладинка проєкту «${project.title}»`}
        loading="lazy"
        className="h-full w-full object-cover"
      />
    </a>
  )
}

/** Кнопки рішень щодо проєкту; поки якесь рішення зберігається, усі неактивні */
const ProjectActions = ({
  project,
  isSaving,
  onView,
  onDecide,
}: {
  project: AdminProject
  isSaving: boolean
  onView?: () => void
  onDecide: (kind: PendingDecision['kind']) => void
}) => {
  const button =
    'rounded-md px-3 py-1 text-xs font-bold shadow-md transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
  return (
    <div className="flex flex-wrap gap-2">
      {onView && (
        <button
          type="button"
          onClick={onView}
          className="rounded-md border border-[#79B7FF] bg-white px-3 py-1 text-xs font-bold transition hover:bg-[#DCECFF]"
        >
          Переглянути
        </button>
      )}
      {project.status === 'published' && (
        <button
          type="button"
          disabled={isSaving}
          onClick={() => onDecide('hide')}
          className={`${button} bg-[#F1D387]`}
        >
          Приховати
        </button>
      )}
      {project.status === 'hidden' && (
        <button
          type="button"
          disabled={isSaving}
          onClick={() => onDecide('unhide')}
          className={`${button} bg-[#79B7FF]`}
        >
          Повернути
        </button>
      )}
      {project.cover_url && (
        <button
          type="button"
          disabled={isSaving}
          onClick={() => onDecide('photo')}
          className={`${button} border border-[#E14848] bg-white text-[#E14848]`}
        >
          Видалити фото
        </button>
      )}
      <button
        type="button"
        disabled={isSaving}
        onClick={() => onDecide('delete')}
        className={`${button} bg-[#E14848] text-white`}
      >
        Видалити
      </button>
    </div>
  )
}

/** Усе, що організація вказала в проєкті: адміністратор бачить і непублічні проєкти */
const ProjectDetailsDialog = ({
  project,
  isSaving,
  onDecide,
  onClose,
}: {
  project: AdminProject
  isSaving: boolean
  onDecide: (kind: PendingDecision['kind']) => void
  onClose: () => void
}) => {
  const { data: categories } = useCategories()
  const { cities } = useCities()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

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
    { label: 'Статус', value: STATUS_STYLES[project.status].label },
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
    {
      label: 'Вимоги',
      value: [
        project.is_adult_only ? '18+' : null,
        `рівень від «${EXPERIENCE_LABELS[project.experience_level]}»`,
      ]
        .filter(Boolean)
        .join(', '),
    },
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-project-title"
        className="flex max-h-full w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-xl bg-white p-5 shadow-lg"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="admin-project-title" className="text-lg font-bold">
            {project.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-[#DCECFF]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ProjectCover project={project} size="lg" />

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {rows.map((row) => (
            <React.Fragment key={row.label}>
              <dt className="font-bold">{row.label}:</dt>
              <dd className="min-w-0 break-words whitespace-pre-line">
                {row.value}
              </dd>
            </React.Fragment>
          ))}
        </dl>

        <div>
          <div className="mb-1 text-sm font-bold">Опис</div>
          <p className="text-sm break-words whitespace-pre-line">
            {project.description || '—'}
          </p>
        </div>

        {isPubliclyVisible(project) && (
          <Link
            to={`/projects/${project.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-bold text-[#1d4ed8] hover:underline"
          >
            Відкрити сторінку проєкту
          </Link>
        )}

        <div className="border-t border-[#DCECFF] pt-4">
          <ProjectActions
            project={project}
            isSaving={isSaving}
            onDecide={onDecide}
          />
        </div>
      </div>
    </div>
  )
}

export default ProjectsSection
