import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { getApiErrorMessage, hasApiError } from '@/lib/errors'
import { ProjectActions } from '../components/projects/ProjectActions'
import { ProjectCover } from '../components/projects/ProjectCover'
import { ProjectDetailsDialog } from '../components/projects/ProjectDetailsDialog'
import { ReasonDialog } from '../components/ReasonDialog'
import { StatusBadge } from '../components/StatusBadge'
import {
  ListError,
  ListNotice,
  SearchField,
  StatusTabs,
  TablePagination,
  TableStateRow,
} from '../components/TableControls'
import { formatDateTime } from '../format'
import {
  useAdminProjects,
  useDeleteProject,
  useHideProject,
  useRemoveProjectPhoto,
  useUnhideProject,
} from '../hooks'
import type { ModerationVariables } from '../hooks'
import { useAdminList, useDecision } from '../listState'
import type { DecisionConfig } from '../listState'
import {
  isPubliclyVisible,
  ORG_STATUS_NOTES,
  PROJECT_STATUS_STYLES,
  PROJECT_STATUS_TABS,
} from '../statuses'
import type {
  AdminProject,
  AdminProjectStatus,
  ProjectDecision,
} from '../types'

const PAGE_SIZE = 10
const COLUMNS = 5

/** Що побачать волонтери після повернення проєкту: каталог показує не кожен опублікований */
const unhideVisibilityNote = (project: AdminProject) => {
  const orgNote = ORG_STATUS_NOTES[project.organization.status]
  if (orgNote) {
    return `, але волонтери його не побачать: ${orgNote.toLowerCase()}.`
  }
  if (project.ends_at && new Date(project.ends_at).getTime() <= Date.now()) {
    return '. Подія вже минула, тож у каталозі його не буде, але сторінка проєкту відкриватиметься.'
  }
  return ' і з’явиться в каталозі.'
}

const DECISIONS: Record<ProjectDecision, DecisionConfig<AdminProject>> = {
  hide: {
    title: 'Приховати проєкт',
    reasonLabel: 'Причина приховування',
    required: true,
    tone: 'danger',
    confirmLabel: 'Приховати',
    pendingLabel: 'Приховуємо...',
    describe: (project) => (
      <>
        <p>
          <b>{project.title}</b> зникне з каталогу й сторінки організації, а
          організація не зможе його змінювати, доки ви його не повернете.
        </p>
        <p>
          Причину отримають учасники організації, що керують проєктами.
          Волонтерів із заявками сповіщення не прийде.
        </p>
      </>
    ),
  },
  unhide: {
    title: 'Повернути проєкт',
    reasonLabel: 'Коментар для організації',
    required: false,
    tone: 'primary',
    confirmLabel: 'Повернути',
    pendingLabel: 'Повертаємо...',
    describe: (project) => (
      <p>
        <b>{project.title}</b> знову стане опублікованим
        {unhideVisibilityNote(project)}
      </p>
    ),
  },
  photo: {
    title: 'Видалити фото проєкту',
    reasonLabel: 'Причина',
    required: true,
    tone: 'danger',
    confirmLabel: 'Видалити фото',
    pendingLabel: 'Видаляємо...',
    describe: (project) => (
      <>
        <p>
          Обкладинку проєкту <b>{project.title}</b> буде видалено назавжди. Сам
          проєкт не зміниться.
        </p>
        <p>
          Причину отримають учасники організації, що керують проєктами.
          Cloudflare може віддавати старе фото ще до доби.
        </p>
      </>
    ),
  },
  delete: {
    title: 'Видалити проєкт назавжди',
    reasonLabel: 'Причина видалення',
    required: true,
    tone: 'danger',
    confirmLabel: 'Видалити назавжди',
    pendingLabel: 'Видаляємо...',
    describe: (project) => (
      <>
        <p>
          <b>{project.title}</b> буде видалено разом із заявками, участю й
          відгуками. Години, нараховані за нього, зникнуть із балансу
          волонтерів, а їхній рівень може знизитися. Скасувати це не можна.
        </p>
        <p>
          Організація й волонтери із заявками чи участю отримають сповіщення з
          причиною. Для спірних випадків краще приховати проєкт.
        </p>
      </>
    ),
  },
}

/** Текст помилки рішення щодо проєкту */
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

/** Статус змінив інший адміністратор чи проєкт видалено: рішення вже не актуальне */
const isOutdated = (error: unknown) =>
  hasApiError(error, 'project_not_hideable') ||
  hasApiError(error, 'project_not_hidden') ||
  hasApiError(error, 'project_not_found')

/** Модерація проєктів: приховування, повернення, видалення фото й проєкту (задачі 510, 311) */
export const ProjectsSection: React.FC = () => {
  const [organization, setOrganization] = useState<
    AdminProject['organization'] | null
  >(null)
  const list = useAdminList<AdminProjectStatus>({
    pageSize: PAGE_SIZE,
    extraFilter: organization?.id ?? null,
  })
  const { data, isPending, isError, error, isPlaceholderData, refetch } =
    useAdminProjects({ ...list.params, organization_id: organization?.id })
  list.fitToTotal(data?.total, isPlaceholderData)
  const pageItems = data?.items ?? []

  const [viewing, setViewing] = useState<AdminProject | null>(null)
  const decisions = useDecision<ProjectDecision, AdminProject>()
  const mutations: Record<
    ProjectDecision,
    {
      mutateAsync: (variables: ModerationVariables) => Promise<unknown>
      isPending: boolean
    }
  > = {
    hide: useHideProject(),
    unhide: useUnhideProject(),
    photo: useRemoveProjectPhoto(),
    delete: useDeleteProject(),
  }
  const isSaving = Object.values(mutations).some((m) => m.isPending)

  const submit = async (reason: string) => {
    const current = decisions.decision
    if (!current) return
    const { kind, item } = current
    const result = await decisions.submit(
      () => mutations[kind].mutateAsync({ id: item.id, reason }),
      { errorText: moderationErrorText, isOutdated },
    )
    // Перегляд, з якого відкрили рішення, показував би вже старі дані
    if (result !== 'failed') setViewing(null)
  }

  const current = decisions.decision
  const config = current ? DECISIONS[current.kind] : null

  return (
    <div>
      <h1 className="mb-6 inline-block rounded-lg bg-[#F1D387] px-4 py-2 text-xl font-bold shadow-sm">
        Проєкти
      </h1>

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchField
          value={list.searchInput}
          placeholder="Пошук за назвою проєкту"
          onChange={list.setSearchInput}
        />
        <StatusTabs
          options={PROJECT_STATUS_TABS}
          value={list.status}
          label="Статус проєкту"
          onChange={list.setStatus}
        />
      </div>

      {organization && (
        <div className="mb-4 flex items-center gap-2 text-sm">
          <span className="text-[#8B99AA]">Організація:</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#79B7FF] bg-[#DCECFF] py-0.5 pr-1 pl-3 font-bold">
            {organization.name}
            <button
              type="button"
              onClick={() => setOrganization(null)}
              aria-label="Показати проєкти всіх організацій"
              className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-[#79B7FF]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        </div>
      )}

      {decisions.notice && <ListNotice>{decisions.notice}</ListNotice>}
      {isError && data && (
        <ListError
          error={error}
          fallback="Не вдалося завантажити проєкти."
          hasRows
          colSpan={COLUMNS}
          onRetry={() => void refetch()}
        />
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
              <ListError
                error={error}
                fallback="Не вдалося завантажити проєкти."
                hasRows={false}
                colSpan={COLUMNS}
                onRetry={() => void refetch()}
              />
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
                      onClick={() => setOrganization(project.organization)}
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
                    <StatusBadge
                      {...PROJECT_STATUS_STYLES[project.status]}
                      reason={project.hidden_reason}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <ProjectActions
                      project={project}
                      isSaving={isSaving}
                      onView={() => setViewing(project)}
                      onDecide={(kind) => decisions.open(kind, project)}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <TablePagination
          page={list.page}
          pageSize={PAGE_SIZE}
          itemsCount={pageItems.length}
          total={data?.total ?? 0}
          isPlaceholderData={isPlaceholderData}
          onPageChange={list.setPage}
        />
      </div>

      {/* Поки відкрите вікно рішення, перегляд прихований; після «Скасувати» він повертається */}
      {viewing && !current && (
        <ProjectDetailsDialog
          project={viewing}
          isSaving={isSaving}
          onDecide={(kind) => decisions.open(kind, viewing)}
          onClose={() => setViewing(null)}
        />
      )}

      {current && config && (
        <ReasonDialog
          title={config.title}
          reasonLabel={config.reasonLabel}
          required={config.required}
          tone={config.tone}
          confirmLabel={config.confirmLabel}
          pendingLabel={config.pendingLabel}
          isPending={mutations[current.kind].isPending}
          error={decisions.dialogError}
          onConfirm={(reason) => void submit(reason)}
          onCancel={decisions.close}
        >
          {config.describe(current.item)}
        </ReasonDialog>
      )}
    </div>
  )
}

export default ProjectsSection
