import type { ReactNode } from 'react'
import { cardClass } from '@/components/ui'
import { formatDraftSavedAt } from '@/features/organizations/organizationForm'
import { REVIEW_TERM } from '@/features/organizations/utils'

const Step = ({
  number,
  title,
  current = false,
  children,
}: {
  number: number
  title: string
  current?: boolean
  children: ReactNode
}) => (
  <li
    aria-current={current ? 'step' : undefined}
    className="flex items-start gap-3"
  >
    <span
      aria-hidden="true"
      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
        current ? 'bg-main-light text-black' : 'bg-main-faint text-muted-strong'
      }`}
    >
      {number}
    </span>
    <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
      <span className="text-sm font-semibold text-black">{title}</span>
      {children}
    </div>
  </li>
)

/**
 * «Етапи перевірки» за макетом Figma: де зараз заявка й скільки чекати. Під першим етапом —
 * чи збережено чернетку: так видно, що дані не загубляться, якщо піти зі сторінки
 */
export const ReviewStepsCard = ({
  savedAt,
  hasUnsavedChanges,
}: {
  /** Час останнього збереження чернетки; null — чернетки ще немає */
  savedAt: string | null
  hasUnsavedChanges: boolean
}) => (
  <aside aria-labelledby="review-steps-title" className={cardClass}>
    <h2 id="review-steps-title" className="text-lg font-bold text-black">
      Етапи перевірки
    </h2>
    <ol className="flex flex-col gap-4">
      <Step number={1} title="Чернетка" current>
        <span className="text-xs text-muted-strong">
          Заявку ще не надіслано.
        </span>
        {/* Зміни стану зачитуються, але не перебивають того, хто заповнює форму */}
        <span role="status" className="text-xs text-muted-strong">
          {hasUnsavedChanges ? (
            <span className="font-medium text-warning">
              Є незбережені зміни.
            </span>
          ) : savedAt ? (
            `Чернетку збережено ${formatDraftSavedAt(savedAt)}.`
          ) : null}
        </span>
      </Step>
      <Step number={2} title="Перевірка">
        <span className="text-xs text-muted-strong">
          {`${REVIEW_TERM[0].toUpperCase()}${REVIEW_TERM.slice(1)} після подання.`}
        </span>
      </Step>
      <Step number={3} title="Рішення">
        <span className="text-xs text-muted-strong">
          З’явиться після перевірки.
        </span>
      </Step>
    </ol>
  </aside>
)
