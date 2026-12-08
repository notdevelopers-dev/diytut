import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  actionButtonClass,
  cardClass,
  cardListClass,
  Chip,
  EmptyNote,
  PageHeader,
  pageContainerClass,
  pageHeaderMutedClass,
} from '@/components/ui'
import type { ChipTone } from '@/components/ui'
import { MyRequestActions } from '@/features/projects/components/MyRequestActions'
import { MY_REQUESTS_PAGE_SIZE } from '@/features/projects/api'
import {
  useMyProjectRequests,
  useMyProjectRequestStatuses,
  useOrganizationNames,
} from '@/features/projects/hooks'
import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import type { JoinRequestStatus } from '@/types/organization'

const STATUS_CHIPS: Record<
  JoinRequestStatus,
  { label: string; tone: ChipTone }
> = {
  pending: { label: 'Очікує', tone: 'waiting' },
  accepted: { label: 'Прийнято', tone: 'success' },
  rejected: { label: 'Відхилено', tone: 'danger' },
  cancelled: { label: 'Скасовано', tone: 'muted' },
}

/** "2026-12-01" → "01.12.2026" (день уже за київським часом, без зсуву поясу) */
const formatDay = (day: string | null) => {
  const match = day?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? `${match[3]}.${match[2]}.${match[1]}` : null
}

const kyivDateTime = new Intl.DateTimeFormat('uk-UA', {
  timeZone: KYIV_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const pagerButton =
  'flex size-9 cursor-pointer items-center justify-center rounded-full border border-main-light bg-white text-black transition-colors hover:bg-main-faint disabled:cursor-not-allowed disabled:opacity-40'

/**
 * «Мої заявки» (SCRUM-148, /my/applications): заявки волонтера на проєкти списком у
 * картці — проєкт, організація, дати, статус і дії (скасувати, подати знову).
 */
export const MyApplicationsPage = () => {
  const [offset, setOffset] = useState(0)
  const [openMessageId, setOpenMessageId] = useState<number | null>(null)
  const { data, isLoading, isError, isPlaceholderData, refetch } =
    useMyProjectRequests(offset)
  const { data: organizationNames } = useOrganizationNames()
  const items = data?.items ?? []
  // Останні заявки на проєкти сторінки одним запитом: дії лише для них
  const projectIds = [...new Set(items.map((item) => item.project.id))]
  const latest = useMyProjectRequestStatuses(projectIds)

  return (
    <div className="pb-10">
      <PageHeader>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-black sm:text-3xl">
            Мої заявки
          </h1>
          <p className={`text-sm ${pageHeaderMutedClass}`}>
            Заявки на участь у проєктах: що з ними зараз і що можна зробити.
          </p>
        </div>
      </PageHeader>

      <div className={`${pageContainerClass} mt-5`}>
        {isLoading ? (
          <div aria-busy="true" className={`${cardClass} animate-pulse`}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 rounded-lg bg-main-light" />
            ))}
          </div>
        ) : isError ? (
          <div data-testid="error-state" className={cardClass}>
            <EmptyNote
              title="Не вдалося завантажити заявки"
              text="Перевірте з’єднання й спробуйте ще раз."
            >
              <button
                type="button"
                onClick={() => void refetch()}
                className={`${actionButtonClass.primary} mt-2`}
              >
                Спробувати знову
              </button>
            </EmptyNote>
          </div>
        ) : items.length === 0 && offset === 0 ? (
          <div data-testid="empty-state" className={cardClass}>
            <EmptyNote
              title="Ще немає заявок"
              text="Оберіть проєкт у каталозі й натисніть «Приєднатись» — заявка з’явиться тут."
            >
              <Link
                to="/projects"
                className={`${actionButtonClass.primary} mt-2`}
              >
                До каталогу проєктів
              </Link>
            </EmptyNote>
          </div>
        ) : (
          <section
            aria-label="Заявки"
            className={`${cardClass} @container gap-0 py-2 sm:py-2`}
          >
            <ul
              className={`${cardListClass} transition-opacity ${
                isPlaceholderData ? 'opacity-60' : ''
              }`}
            >
              {items.map((request) => {
                const { project } = request
                const startDay = formatDay(project.starts_on)
                const endDay = formatDay(project.ends_on)
                const days =
                  startDay && endDay && endDay !== startDay
                    ? `${startDay} – ${endDay}`
                    : startDay
                const chip = STATUS_CHIPS[request.status]
                const isMessageOpen = openMessageId === request.id
                const messageId = `my-request-message-${request.id}`
                return (
                  <li
                    key={request.id}
                    data-testid="my-request-row"
                    data-status={request.status}
                    className="flex flex-col gap-3 py-4"
                  >
                    <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-center @2xl:gap-4">
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <Link
                          to={`/projects/${project.id}`}
                          className="font-medium break-words text-black no-underline hover:text-main hover:underline"
                        >
                          {project.title}
                        </Link>
                        <p className="text-xs break-words text-muted-strong">
                          {organizationNames?.get(project.organization_id) && (
                            <>
                              <Link
                                to={`/organizations/${project.organization_id}`}
                                className="text-muted-strong no-underline hover:text-black hover:underline"
                              >
                                {organizationNames.get(project.organization_id)}
                              </Link>
                              {' · '}
                            </>
                          )}
                          {days ? `Подія ${days}` : 'Дату події не вказано'}
                          {' · '}
                          Подано{' '}
                          {kyivDateTime.format(new Date(request.created_at))}
                        </p>
                        {request.message && (
                          <button
                            type="button"
                            onClick={() =>
                              setOpenMessageId(
                                isMessageOpen ? null : request.id,
                              )
                            }
                            aria-expanded={isMessageOpen}
                            aria-controls={messageId}
                            className="self-start cursor-pointer text-xs text-muted-strong underline underline-offset-2 hover:text-black"
                          >
                            {isMessageOpen
                              ? 'Сховати лист'
                              : 'Ваш супровідний лист'}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 @2xl:w-80 @2xl:shrink-0 @2xl:justify-end">
                        <Chip tone={chip.tone} testId="my-request-status">
                          {chip.label}
                        </Chip>
                        <MyRequestActions
                          request={request}
                          latest={latest.statuses.get(project.id)}
                        />
                      </div>
                    </div>
                    {isMessageOpen && (
                      <p
                        id={messageId}
                        className="rounded-lg bg-main-faint px-3 py-2 text-sm break-words whitespace-pre-line text-black"
                      >
                        {request.message}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>

            {/* Загальної кількості бекенд не віддає: лише сторінки вперед і назад */}
            {(offset > 0 || data?.hasMore) && (
              <div className="flex items-center justify-between gap-3 border-t border-main-light pt-3 pb-2 text-sm text-muted-strong">
                <span>
                  Показано {offset + 1}–{offset + items.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Попередня сторінка"
                    disabled={offset === 0}
                    onClick={() =>
                      setOffset(Math.max(0, offset - MY_REQUESTS_PAGE_SIZE))
                    }
                    className={pagerButton}
                  >
                    <ChevronLeft aria-hidden="true" className="size-4" />
                  </button>
                  <span className="min-w-6 text-center text-black">
                    {offset / MY_REQUESTS_PAGE_SIZE + 1}
                  </span>
                  <button
                    type="button"
                    aria-label="Наступна сторінка"
                    disabled={!data?.hasMore || isPlaceholderData}
                    onClick={() => setOffset(offset + MY_REQUESTS_PAGE_SIZE)}
                    className={pagerButton}
                  >
                    <ChevronRight aria-hidden="true" className="size-4" />
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

export default MyApplicationsPage
