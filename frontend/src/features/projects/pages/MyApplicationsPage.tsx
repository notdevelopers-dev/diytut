import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import { MyRequestActions } from '@/features/projects/components/MyRequestActions'
import { MY_REQUESTS_PAGE_SIZE } from '@/features/projects/api'
import {
  useMyProjectRequests,
  useMyProjectRequestStatuses,
} from '@/features/projects/hooks'
import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import type { JoinRequestStatus } from '@/types/organization'

const STATUS_BADGES: Record<
  JoinRequestStatus,
  { label: string; tone: string }
> = {
  pending: { label: 'Очікує', tone: 'bg-info' },
  accepted: { label: 'Прийнято', tone: 'bg-[#B5F291]' },
  rejected: { label: 'Відхилено', tone: 'bg-[#E14848] text-white' },
  cancelled: { label: 'Скасовано', tone: 'bg-[#8B99AA] text-white' },
}

/** "2026-12-01" → "01.12.2026" (день уже за київським часом, без зсуву поясу) */
const formatDay = (day: string | null) => {
  const match = day?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? `${match[3]}.${match[2]}.${match[1]}` : null
}

const kyivDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: KYIV_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const kyivTime = new Intl.DateTimeFormat('uk-UA', {
  timeZone: KYIV_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
})

const cellClass = 'px-2 py-2 align-middle'
/** Колонка проєкту не зникає, коли таблицю на телефоні прокручують убік */
const stickyCell = 'sticky left-0 z-10 w-[140px] max-w-[140px]'
const pagerButton =
  'flex h-7 w-[33px] cursor-pointer items-center justify-center rounded-[5px] bg-[#C2D4EA] text-sm text-black transition-colors hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40'

/**
 * «Мої заявки» (SCRUM-148, /my/applications) за макетом Figma «My applications»:
 * заявки волонтера на проєкти зі статусом і діями — скасувати, подати знову.
 */
export const MyApplicationsPage = () => {
  const [offset, setOffset] = useState(0)
  const [openMessageId, setOpenMessageId] = useState<number | null>(null)
  const { data, isLoading, isError, isPlaceholderData, refetch } =
    useMyProjectRequests(offset)
  const items = data?.items ?? []
  // Останні заявки на проєкти сторінки одним запитом: дії лише для них
  const projectIds = [...new Set(items.map((item) => item.project.id))]
  const latest = useMyProjectRequestStatuses(projectIds)

  return (
    <div className="mx-auto w-full max-w-[851px] px-3 py-6 lg:px-6">
      <h1 className="mb-6 w-fit rounded-[5px] bg-info px-5 py-0.5 text-3xl font-normal text-black">
        Мої заявки
      </h1>

      {isLoading ? (
        <div aria-busy="true" className="flex animate-pulse flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[52px] rounded-[5px] bg-[#DCECFF]" />
          ))}
        </div>
      ) : isError ? (
        <div
          data-testid="error-state"
          className="rounded-[5px] border border-red-300 bg-red-50 p-6 text-center"
        >
          <p className="mb-3 text-base text-black">
            Не вдалося завантажити заявки
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="cursor-pointer rounded-[5px] bg-main px-4 py-2 text-sm text-black hover:bg-main-hover"
          >
            Спробувати знову
          </button>
        </div>
      ) : items.length === 0 && offset === 0 ? (
        <div
          data-testid="empty-state"
          className="flex flex-col items-center gap-4 py-12 text-center"
        >
          <p className="text-3xl text-black">Ще немає заявок</p>
          <Link
            to="/projects"
            className="rounded-[5px] bg-main px-4 py-2 text-sm text-black no-underline hover:bg-main-hover"
          >
            До каталогу проєктів
          </Link>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[5px] border border-main">
          {/* Від планшета таблиця вміщається; на телефоні прокручується вбік, як у макеті */}
          <div className="overflow-x-auto">
            <table
              className={`w-full min-w-[700px] border-collapse text-left text-sm text-black ${
                isPlaceholderData ? 'opacity-60' : ''
              }`}
            >
              <thead className="bg-info">
                <tr>
                  <th
                    className={`${cellClass} ${stickyCell} bg-info font-normal`}
                  >
                    Проєкт
                  </th>
                  <th className={`${cellClass} font-normal`}>Запит</th>
                  <th className={`${cellClass} font-normal`}>Дата події</th>
                  <th className={`${cellClass} font-normal`}>Дата подачі</th>
                  <th className={`${cellClass} text-center font-normal`}>
                    Статус
                  </th>
                  <th className={`${cellClass} text-center font-normal`}>
                    Дії
                  </th>
                </tr>
              </thead>
              <tbody className="bg-[#F7FBFF]">
                {items.map((request) => {
                  const created = new Date(request.created_at)
                  const startDay = formatDay(request.project.starts_on)
                  const endDay = formatDay(request.project.ends_on)
                  const badge = STATUS_BADGES[request.status]
                  const isMessageOpen = openMessageId === request.id
                  return (
                    <Fragment key={request.id}>
                      <tr
                        data-testid="my-request-row"
                        data-status={request.status}
                        className="border-t border-[#DCECFF]"
                      >
                        <td
                          className={`${cellClass} ${stickyCell} bg-[#F7FBFF]`}
                        >
                          <Link
                            to={`/projects/${request.project.id}`}
                            className="flex min-h-7 items-center justify-center rounded-[5px] border border-main bg-white px-2 py-1 text-center leading-tight break-words text-black no-underline hover:underline"
                          >
                            {request.project.title}
                          </Link>
                        </td>
                        <td className={cellClass}>
                          <p>Участь у події</p>
                          {request.message && (
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMessageId(
                                  isMessageOpen ? null : request.id,
                                )
                              }
                              aria-expanded={isMessageOpen}
                              className="mt-1 flex h-6 w-[109px] cursor-pointer items-center justify-center rounded-[5px] border border-main bg-white text-xs text-black hover:bg-[#DCECFF]"
                            >
                              {isMessageOpen ? 'Сховати' : 'Переглянути'}
                            </button>
                          )}
                        </td>
                        <td className={`${cellClass} whitespace-nowrap`}>
                          {startDay ?? '—'}
                          {endDay && endDay !== startDay && (
                            <span className="block">– {endDay}</span>
                          )}
                        </td>
                        <td className={`${cellClass} whitespace-nowrap`}>
                          {kyivDate.format(created)}
                          <span className="block">
                            {kyivTime.format(created)}
                          </span>
                        </td>
                        <td className={`${cellClass} text-center`}>
                          <span
                            className={`inline-flex h-6 w-[88px] items-center justify-center rounded-[5px] text-xs ${badge.tone}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className={`${cellClass} w-[164px] text-center`}>
                          <MyRequestActions
                            request={request}
                            latest={latest.statuses.get(request.project.id)}
                          />
                        </td>
                      </tr>
                      {isMessageOpen && (
                        <tr className="bg-white">
                          <td
                            colSpan={6}
                            className="px-3 pb-3 text-sm break-words whitespace-pre-line"
                          >
                            <span className="text-[#5F6F82]">
                              Ваш супровідний лист:{' '}
                            </span>
                            {request.message}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Загальної кількості бекенд не віддає: лише сторінки вперед і назад */}
          <div className="flex items-center justify-between border-t border-[#DCECFF] bg-[#F7FBFF] px-3 py-1.5 text-xs">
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
                ←
              </button>
              <span className="flex h-7 min-w-[28px] items-center justify-center rounded-[5px] bg-[#DCECFF] px-1">
                {offset / MY_REQUESTS_PAGE_SIZE + 1}
              </span>
              <button
                type="button"
                aria-label="Наступна сторінка"
                disabled={!data?.hasMore || isPlaceholderData}
                onClick={() => setOffset(offset + MY_REQUESTS_PAGE_SIZE)}
                className={pagerButton}
              >
                →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default MyApplicationsPage
