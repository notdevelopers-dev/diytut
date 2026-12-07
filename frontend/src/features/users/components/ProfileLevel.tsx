import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { ProjectReviewForm } from '@/features/projects/components/ProjectReviewForm'
import { useLeftFeedbacks } from '@/features/projects/feedback'
import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import type { VolunteerProfile } from '../api'
import { useMyHoursHistory } from '../hooks'
import {
  formatHoursValue,
  LEVEL_STEPS,
  levelNumber,
  levelProgress,
} from '../level'

const confirmedDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const valueBox =
  'w-[160px] rounded-[5px] border border-[#DCECFF] bg-white px-3 py-0.5 text-sm text-black'

/** Рівень і години біля аватара, як у макеті «volunteer info page» */
export const LevelSummary = ({ profile }: { profile: VolunteerProfile }) => (
  <dl
    data-testid="level-summary"
    className="flex w-full flex-col gap-3 sm:ml-auto sm:w-[330px]"
  >
    <div className="flex items-center justify-between gap-3">
      <dt className="text-sm whitespace-nowrap text-black">Рівень волонтера</dt>
      <dd className={valueBox}>
        {levelNumber(profile.experience_level)} ·{' '}
        {EXPERIENCE_LABELS[profile.experience_level]}
      </dd>
    </div>
    <div className="flex items-center justify-between gap-3">
      <dt className="text-sm whitespace-nowrap text-black">Кількість годин</dt>
      <dd className={valueBox}>{formatHoursValue(profile.confirmed_hours)}</dd>
    </div>
  </dl>
)

/**
 * «Рівень і години» (SCRUM-150): рівень, прогрес до наступного й історія участі з
 * GET /users/me/hours. Макета блоку ще немає (MVP-105), тож вигляд — у стилі профілю.
 */
export const LevelBlock = ({ profile }: { profile: VolunteerProfile }) => {
  const hours = Number(profile.confirmed_hours)
  const isPro = profile.next_level === null
  const progress = levelProgress(profile.experience_level, hours)
  const currentBound =
    LEVEL_STEPS.find((step) => step.level === profile.experience_level)?.to ??
    500
  const history = useMyHoursHistory()
  // Сюди повертаємо фокус після відгуку: кнопки «Залишити відгук» тоді вже немає
  const historyTitleRef = useRef<HTMLHeadingElement>(null)
  const { data: leftFeedbacks = [] } = useLeftFeedbacks()
  const [reviewing, setReviewing] = useState<{
    attendanceId: number
    title: string
  } | null>(null)

  // Зі сторінки проєкту чи сповіщення (?review=<id проєкту>): відкриваємо форму для
  // цієї участі, якщо вона є серед завантаженої історії й за неї нараховано години
  const [searchParams, setSearchParams] = useSearchParams()
  const reviewProjectId = Number(searchParams.get('review')) || 0
  const paramItem = reviewProjectId
    ? history.data?.items.find(
        (entry) =>
          entry.project.id === reviewProjectId &&
          Number(entry.hours) > 0 &&
          !leftFeedbacks.includes(entry.id),
      )
    : undefined
  const activeReview =
    reviewing ??
    (paramItem
      ? { attendanceId: paramItem.id, title: paramItem.project.title }
      : null)
  const closeReview = () => {
    setReviewing(null)
    if (reviewProjectId) {
      setSearchParams(
        (params) => {
          params.delete('review')
          return params
        },
        { replace: true },
      )
    }
  }

  return (
    <section
      aria-labelledby="level-title"
      data-testid="level-block"
      className="flex flex-col gap-4 rounded-lg border border-[#DCECFF] bg-[#F7FBFF] p-4"
    >
      <h2 id="level-title" className="text-lg font-bold text-black">
        Рівень і години
      </h2>

      {/* Прогрес до наступного рівня */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-base text-black">
            <span className="font-medium">
              {EXPERIENCE_LABELS[profile.experience_level]}
            </span>{' '}
            <span className="text-sm text-[#5F6F82]">
              · рівень {levelNumber(profile.experience_level)} з{' '}
              {LEVEL_STEPS.length}
            </span>
          </p>
          <p className="text-sm text-black">
            {formatHoursValue(profile.confirmed_hours)}
          </p>
        </div>
        <div
          role="progressbar"
          aria-label="Прогрес до наступного рівня"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          className="h-3 overflow-hidden rounded-full bg-white ring-1 ring-[#DCECFF]"
        >
          <div
            className="h-full rounded-full bg-main"
            style={{ width: `${progress}%` }}
          />
        </div>
        <p data-testid="level-next" className="text-sm text-[#5F6F82]">
          {isPro
            ? // Години понад 500 рахуються далі й показуються (R-27)
              `Найвищий рівень. Понад межу «Профі» (500 год) — ще ${formatHoursValue(Math.max(0, hours - 500))}.`
            : // Межа рівня включна (R-27): наступний рівень — щойно годин стане більше за неї
              `До межі ${currentBound} год лишилося ${formatHoursValue(Math.max(0, currentBound - hours))}, далі — рівень «${EXPERIENCE_LABELS[profile.next_level!]}».`}
        </p>
        {/* Шкала рівнів R-27 */}
        <ol className="flex flex-wrap gap-1.5" aria-label="Рівні досвіду">
          {LEVEL_STEPS.map((step) => {
            const isCurrent = step.level === profile.experience_level
            return (
              <li
                key={step.level}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${
                  isCurrent
                    ? 'border-main bg-main text-black'
                    : 'border-[#DCECFF] bg-white text-[#5F6F82]'
                }`}
              >
                {EXPERIENCE_LABELS[step.level]}{' '}
                {step.to === null ? `> ${step.from}` : `до ${step.to}`} год
              </li>
            )
          })}
        </ol>
      </div>

      {/* Історія участі */}
      <div className="flex flex-col gap-2">
        <h3
          ref={historyTitleRef}
          tabIndex={-1}
          className="text-base font-medium text-black"
        >
          Історія участі
        </h3>
        {history.isLoading ? (
          <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
            <div className="h-10 rounded-[5px] bg-[#DCECFF]" />
            <div className="h-10 rounded-[5px] bg-[#DCECFF]" />
          </div>
        ) : !history.data ? (
          // Велика помилка — лише без даних: невдале «Показати ще» не ховає вже
          // показаних записів
          <RetryNotice
            message="Не вдалося завантажити історію."
            onRetry={() => void history.refetch()}
            isRetrying={history.isFetching}
          />
        ) : history.data.total === 0 ? (
          <p
            data-testid="hours-history-empty"
            className="text-sm text-[#5F6F82]"
          >
            Годин ще не нараховано: вони з’являться, коли організатор
            підтвердить вашу участь у проєкті.
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {history.data.items.map((item) => {
                const isNoShow = Number(item.hours) === 0
                return (
                  <li
                    key={item.id}
                    data-testid="hours-history-item"
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[5px] border border-[#DCECFF] bg-white px-3 py-2"
                  >
                    <Link
                      to={`/projects/${item.project.id}`}
                      className="min-w-0 flex-1 font-medium break-words text-black underline hover:text-main"
                    >
                      {item.project.title}
                    </Link>
                    <span className="text-xs text-[#5F6F82]">
                      {confirmedDate.format(new Date(item.confirmed_at))}
                    </span>
                    <span
                      className={`inline-flex h-6 items-center rounded-full px-3 text-xs text-black ${
                        isNoShow ? 'bg-[#C2D4EA]' : 'bg-[#B5F291]'
                      }`}
                    >
                      {isNoShow
                        ? 'Не взяли участь'
                        : `+${formatHoursValue(item.hours)}`}
                    </span>
                    {/* Відгук — лише за участь із годинами понад 0 (R-28, SCRUM-151) */}
                    {isNoShow ? (
                      <span
                        className="text-xs text-[#8B99AA]"
                        title="Відгук можна залишити лише після нарахування годин"
                      >
                        Відгук недоступний
                      </span>
                    ) : leftFeedbacks.includes(item.id) ? (
                      <span
                        data-testid="review-left"
                        className="inline-flex h-6 items-center rounded-full border border-[#DCECFF] px-3 text-xs text-[#5F6F82]"
                      >
                        Відгук залишено
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid="review-open"
                        onClick={() =>
                          setReviewing({
                            attendanceId: item.id,
                            title: item.project.title,
                          })
                        }
                        className="h-7 cursor-pointer rounded-[5px] border border-main bg-white px-3 text-xs text-black hover:bg-[#DCECFF]"
                      >
                        Залишити відгук
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
            {history.isFetchNextPageError && (
              <RetryNotice
                variant="inline"
                message="Не вдалося завантажити наступні записи."
                onRetry={() => void history.fetchNextPage()}
                isRetrying={history.isFetchingNextPage}
              />
            )}
            {history.hasNextPage && !history.isFetchNextPageError && (
              <button
                type="button"
                onClick={() => void history.fetchNextPage()}
                disabled={history.isFetchingNextPage}
                className="mx-auto h-8 cursor-pointer rounded-[5px] bg-main px-6 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
              >
                {history.isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
              </button>
            )}
          </>
        )}
      </div>

      {activeReview && (
        <ProjectReviewForm
          attendanceId={activeReview.attendanceId}
          projectTitle={activeReview.title}
          onClose={closeReview}
          fallbackFocusRef={historyTitleRef}
        />
      )}
    </section>
  )
}
