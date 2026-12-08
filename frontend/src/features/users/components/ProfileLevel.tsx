import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { ProjectReviewForm } from '@/features/projects/components/ProjectReviewForm'
import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import type { VolunteerProfile } from '../api'
import { useMyHoursHistory } from '../hooks'
import {
  formatHoursValue,
  LEVEL_STEPS,
  levelNumber,
  levelProgress,
} from '../level'
import {
  cardClass,
  cardTitleClass,
  chipClass,
  cardListClass,
} from '@/components/ui'

const confirmedDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

/**
 * Рівень волонтера (SCRUM-150): звання, підтверджені години, прогрес до наступного рівня
 * й шкала рівнів R-27. Макета блоку ще немає (MVP-105): він стоїть першим у профілі, бо
 * рівень і години — головне, що волонтер тут шукає.
 */
export const LevelCard = ({ profile }: { profile: VolunteerProfile }) => {
  const hours = Number(profile.confirmed_hours)
  const isPro = profile.next_level === null
  const progress = levelProgress(profile.experience_level, hours)
  const current = levelNumber(profile.experience_level)
  const currentBound =
    LEVEL_STEPS.find((step) => step.level === profile.experience_level)?.to ??
    500

  return (
    <section
      aria-labelledby="level-title"
      data-testid="level-block"
      className={cardClass}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="flex flex-col gap-0.5">
          <h2
            id="level-title"
            className="text-sm font-normal text-muted-strong"
          >
            Рівень волонтера · {current} з {LEVEL_STEPS.length}
          </h2>
          <p className="font-head text-2xl text-black sm:text-3xl">
            {EXPERIENCE_LABELS[profile.experience_level]}
          </p>
        </div>
        <div className="flex flex-col gap-0.5 sm:items-end">
          <span className="text-sm text-muted-strong">Підтверджено годин</span>
          <span
            data-testid="level-hours"
            className="font-head text-2xl text-black sm:text-3xl"
          >
            {formatHoursValue(profile.confirmed_hours)}
          </span>
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="Прогрес до наступного рівня"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        className="h-3 overflow-hidden rounded-full bg-main-light"
      >
        <div
          className="h-full rounded-full bg-main"
          style={{ width: `${progress}%` }}
        />
      </div>
      <p data-testid="level-next" className="-mt-1 text-sm text-black">
        {isPro
          ? // Години понад 500 рахуються далі й показуються (R-27)
            `Найвищий рівень. Понад межу «Профі» (500 год) — ще ${formatHoursValue(Math.max(0, hours - 500))}.`
          : // Межа рівня включна (R-27): наступний рівень — щойно годин стане більше за неї
            `До межі ${currentBound} год лишилося ${formatHoursValue(Math.max(0, currentBound - hours))}, далі — рівень «${EXPERIENCE_LABELS[profile.next_level!]}».`}
      </p>

      {/* Шкала рівнів R-27: пройдені й поточний рівні зафарбовані. На телефоні підписано
          лише поточний рівень: п'ять назв у вузьких колонках ламаються посеред слова */}
      <ol
        aria-label="Рівні досвіду"
        className="grid grid-cols-5 gap-1.5 text-[11px] leading-tight sm:text-xs"
      >
        {LEVEL_STEPS.map((step, index) => {
          const isCurrent = step.level === profile.experience_level
          const isPassed = index + 1 < current
          return (
            <li
              key={step.level}
              aria-current={isCurrent ? 'step' : undefined}
              className="flex min-w-0 flex-col gap-1"
            >
              <span
                className={`h-1.5 rounded-full ${
                  isCurrent
                    ? 'bg-main'
                    : isPassed
                      ? 'bg-main/45'
                      : 'bg-main-light'
                }`}
              />
              <span
                className={
                  isCurrent
                    ? 'font-bold whitespace-nowrap text-black sm:whitespace-normal'
                    : 'hidden break-words text-muted-strong sm:block'
                }
              >
                {EXPERIENCE_LABELS[step.level]}
              </span>
              <span className="hidden text-muted sm:block">
                {step.to === null ? `> ${step.from}` : `до ${step.to}`} год
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/**
 * Історія участі з GET /users/me/hours: за що й коли нараховано години, і відгук про
 * проєкт (R-28, SCRUM-151) прямо з рядка.
 */
export const HoursHistoryCard = () => {
  const history = useMyHoursHistory()
  // Сюди повертаємо фокус після відгуку: кнопки «Залишити відгук» тоді вже немає
  const historyTitleRef = useRef<HTMLHeadingElement>(null)
  const [reviewing, setReviewing] = useState<{
    attendanceId: number
    title: string
  } | null>(null)

  return (
    <section aria-labelledby="hours-history-title" className={cardClass}>
      <h2
        id="hours-history-title"
        ref={historyTitleRef}
        tabIndex={-1}
        className={cardTitleClass}
      >
        Історія участі
      </h2>
      {history.isLoading ? (
        <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
          <div className="h-12 rounded-[5px] bg-main-light" />
          <div className="h-12 rounded-[5px] bg-main-light" />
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
          className="text-sm text-muted-strong"
        >
          Годин ще не нараховано: вони з’являться, коли організатор підтвердить
          вашу участь у проєкті.{' '}
          <Link to="/projects" className="text-black underline">
            Знайти проєкт
          </Link>
        </p>
      ) : (
        <>
          <ul className={`-my-2 ${cardListClass}`}>
            {history.data.items.map((item) => {
              const isNoShow = Number(item.hours) === 0
              return (
                <li
                  key={item.id}
                  data-testid="hours-history-item"
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
                >
                  <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                    <Link
                      to={`/projects/${item.project.id}`}
                      className="font-medium break-words text-black no-underline hover:text-main hover:underline"
                    >
                      {item.project.title}
                    </Link>
                    <span className="text-xs text-muted-strong">
                      Підтверджено{' '}
                      {confirmedDate.format(new Date(item.confirmed_at))}
                    </span>
                  </div>
                  <span
                    className={`inline-flex h-7 shrink-0 items-center rounded-full px-3 text-sm whitespace-nowrap text-black ${
                      isNoShow ? 'bg-main-dim' : 'bg-success'
                    }`}
                  >
                    {isNoShow
                      ? 'Не взяли участь'
                      : `+${formatHoursValue(item.hours)}`}
                  </span>
                  {/* Відгук — лише за участь із годинами понад 0 (R-28, SCRUM-151) */}
                  <span className="flex w-[170px] shrink-0 justify-end">
                    {isNoShow ? (
                      <span
                        className="text-xs text-muted"
                        title="Відгук можна залишити лише після нарахування годин"
                      >
                        Відгук недоступний
                      </span>
                    ) : item.has_project_feedback ? (
                      <span
                        data-testid="review-left"
                        className={chipClass('muted')}
                      >
                        ✓ Відгук залишено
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
                        className="h-8 cursor-pointer rounded-full bg-info px-4 text-sm whitespace-nowrap text-black transition hover:brightness-95"
                      >
                        Залишити відгук
                      </button>
                    )}
                  </span>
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

      {reviewing && (
        <ProjectReviewForm
          attendanceId={reviewing.attendanceId}
          projectTitle={reviewing.title}
          onClose={() => setReviewing(null)}
          fallbackFocusRef={historyTitleRef}
        />
      )}
    </section>
  )
}
