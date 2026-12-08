import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import type { VolunteerProfile } from '../api'
import {
  formatHoursValue,
  LEVEL_STEPS,
  levelNumber,
  levelProgress,
} from '../level'
import { cardClass } from '@/components/ui'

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
