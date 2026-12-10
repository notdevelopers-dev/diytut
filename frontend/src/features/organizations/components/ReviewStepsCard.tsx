import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { cardClass } from '@/components/ui'
import { formatDraftSavedAt } from '@/features/organizations/organizationForm'
import { REVIEW_TERM } from '@/features/organizations/utils'

type StepState = 'done' | 'current' | 'upcoming'

const Step = ({
  number,
  title,
  state,
  children,
}: {
  number: number
  title: string
  state: StepState
  children: ReactNode
}) => (
  <li
    aria-current={state === 'current' ? 'step' : undefined}
    className="flex items-start gap-3"
  >
    <span
      aria-hidden="true"
      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
        state === 'done'
          ? 'bg-main text-black'
          : state === 'current'
            ? 'bg-main-light text-black'
            : 'bg-main-faint text-muted-strong'
      }`}
    >
      {state === 'done' ? <Check className="size-4" /> : number}
    </span>
    <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
      <span className="text-sm font-semibold text-black">
        {title}
        {state === 'done' && <span className="sr-only"> (завершено)</span>}
      </span>
      {children}
    </div>
  </li>
)

const StepNote = ({ children }: { children: ReactNode }) => (
  <span className="text-xs text-muted-strong">{children}</span>
)

/**
 * Де зараз заявка: ще чернетка (форма створення) чи вже подана організація зі своїм
 * статусом (форма редагування)
 */
export type ReviewStage =
  | {
      kind: 'draft'
      /** Час останнього збереження чернетки; null — чернетки ще немає */
      savedAt: string | null
      hasUnsavedChanges: boolean
    }
  | { kind: 'pending' | 'rejected' | 'approved' }

const reviewTerm = `${REVIEW_TERM[0].toUpperCase()}${REVIEW_TERM.slice(1)}`

/**
 * «Етапи перевірки» за макетом Figma: де зараз заявка й скільки чекати. У чернетки під
 * першим етапом видно, чи її збережено: так ясно, що дані не загубляться, якщо піти зі
 * сторінки. У поданої організації пройдені етапи позначено галочкою
 */
export const ReviewStepsCard = ({ stage }: { stage: ReviewStage }) => {
  const isDraft = stage.kind === 'draft'
  const isDecided = stage.kind === 'rejected' || stage.kind === 'approved'
  return (
    <aside aria-labelledby="review-steps-title" className={cardClass}>
      <h2 id="review-steps-title" className="text-lg font-bold text-black">
        Етапи перевірки
      </h2>
      <ol className="flex flex-col gap-4">
        <Step number={1} title="Чернетка" state={isDraft ? 'current' : 'done'}>
          {stage.kind === 'draft' ? (
            <>
              <StepNote>Заявку ще не надіслано.</StepNote>
              {/* Зміни стану зачитуються, але не перебивають того, хто заповнює форму */}
              <span role="status" className="text-xs text-muted-strong">
                {stage.hasUnsavedChanges ? (
                  <span className="font-medium text-warning">
                    Є незбережені зміни.
                  </span>
                ) : stage.savedAt ? (
                  `Чернетку збережено ${formatDraftSavedAt(stage.savedAt)}.`
                ) : null}
              </span>
            </>
          ) : (
            <StepNote>Заявку надіслано.</StepNote>
          )}
        </Step>
        <Step
          number={2}
          title="Перевірка"
          state={
            isDraft ? 'upcoming' : stage.kind === 'pending' ? 'current' : 'done'
          }
        >
          <StepNote>
            {isDecided
              ? 'Завершено.'
              : stage.kind === 'pending'
                ? `${reviewTerm}.`
                : `${reviewTerm} після подання.`}
          </StepNote>
        </Step>
        <Step
          number={3}
          title="Рішення"
          state={
            stage.kind === 'approved'
              ? 'done'
              : stage.kind === 'rejected'
                ? 'current'
                : 'upcoming'
          }
        >
          <StepNote>
            {stage.kind === 'approved' ? (
              'Організацію схвалено.'
            ) : stage.kind === 'rejected' ? (
              <span className="font-medium text-danger-strong">
                Заявку відхилено.
              </span>
            ) : (
              'З’явиться після перевірки.'
            )}
          </StepNote>
        </Step>
      </ol>
    </aside>
  )
}
