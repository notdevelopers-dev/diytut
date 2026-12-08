import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import clockIcon from '@/assets/icons/clock.svg'
import memberCheckIcon from '@/assets/icons/member-check.svg'
import { useToast } from '@/components/feedback'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useAuth } from '@/features/auth/hooks'
import { JoinRequestModal } from '@/features/organizations/components/JoinRequestModal'
import {
  useCancelProjectJoinRequest,
  useCreateProjectJoinRequest,
} from '@/features/projects/hooks'
import {
  CANCEL_CLOSED_TEXT,
  PROJECT_CANCEL_RULES,
  useCanCancel,
} from '@/features/projects/cancelWindow'
import {
  formatRetryAfter,
  projectCancelErrorText,
  projectJoinErrorText,
} from '@/features/projects/utils'
import { useNowUntil } from '@/hooks/useNowUntil'
import type { ProjectJoinRequestStatus } from '@/types/project'

/**
 * Класи кнопки й позначок: на всю ширину картки в каталозі (нижчі) і бічної картки
 * на сторінці проєкту. waiting — «Запит очікує» й «Запит відхилено»
 */
const VARIANTS = {
  card: {
    wrap: 'flex flex-col gap-1.5',
    pill: 'flex h-9 w-full items-center justify-center gap-1.5 rounded-full text-sm font-medium',
    waiting: 'bg-main-faint text-muted-strong',
    button:
      'flex h-9 w-full cursor-pointer items-center justify-center rounded-full border border-main/40 bg-main-light text-sm font-medium text-black transition-colors hover:bg-main-light-hover',
    link: 'mx-auto block cursor-pointer text-xs text-muted-strong underline underline-offset-2 hover:text-black disabled:cursor-wait',
    hint: 'text-center text-xs text-muted-strong',
    skeleton: 'h-9 w-full animate-pulse rounded-full bg-main-light',
    icon: 16,
  },
  page: {
    wrap: 'flex flex-col gap-2',
    pill: 'flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-medium',
    waiting: 'bg-main-light text-muted-cream',
    button:
      'flex h-11 w-full cursor-pointer items-center justify-center rounded-full bg-main text-sm font-medium text-black transition-colors hover:bg-main-hover',
    link: 'mx-auto block cursor-pointer text-sm text-muted-strong underline underline-offset-2 hover:text-black disabled:cursor-wait',
    hint: 'text-center text-xs text-muted-strong',
    skeleton: 'h-11 w-full animate-pulse rounded-full bg-main-light',
    icon: 18,
  },
} as const

interface ProjectJoinActionProps {
  projectId: number
  projectTitle: string
  /** Остання заявка користувача на проєкт; `null` чи `undefined` — заявки немає */
  status?: ProjectJoinRequestStatus | null
  isLoading?: boolean
  /** card — у картці каталогу (за замовчуванням), page — на сторінці проєкту */
  variant?: keyof typeof VARIANTS
}

/**
 * Кнопка «Приєднатись» на картці проєкту та її стани: «Запит очікує», «Ви учасник»,
 * «Запит відхилено» (після паузи — «Подати знову»). Скасувати можна заявку в очікуванні
 * чи схвалену (R-23).
 */
export const ProjectJoinAction = ({
  projectId,
  projectTitle,
  status,
  isLoading,
  variant = 'card',
}: ProjectJoinActionProps) => {
  const {
    wrap: wrapClass,
    pill: pillClass,
    waiting: waitingClass,
    button: buttonClass,
    link: linkButtonClass,
    hint: hintClass,
    skeleton: skeletonClass,
    icon: iconSize,
  } = VARIANTS[variant]
  const [isModalOpen, setIsModalOpen] = useState(false)
  /** Відкрите вікно підтвердження скасування (замість системного window.confirm) */
  const [isCancelOpen, setIsCancelOpen] = useState(false)
  const { isAuthenticated, isProfileComplete } = useAuth()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const createJoinRequest = useCreateProjectJoinRequest(projectId)
  const cancelJoinRequest = useCancelProjectJoinRequest(projectId)
  // Кнопка «Подати знову» з'являється сама, щойно минула пауза
  const { now, target: reapplyAt } = useNowUntil(status?.can_reapply_at ?? null)
  const canCancel = useCanCancel(status)

  const openModal = () => {
    // Не увійшов — на сторінку входу; анкету не заповнив — спершу анкета
    if (!isAuthenticated) {
      void navigate('/login')
      return
    }
    if (!isProfileComplete) {
      void navigate('/register/complete')
      return
    }
    createJoinRequest.reset()
    setIsModalOpen(true)
  }

  const handleSubmit = (message: string) => {
    createJoinRequest.mutate(message, {
      onSuccess: () => {
        setIsModalOpen(false)
        showToast('Запит на участь надіслано')
      },
    })
  }

  const handleCancel = () => {
    cancelJoinRequest.mutate(undefined, {
      onSuccess: () => showToast('Запит скасовано'),
      onError: (error) => showToast(projectCancelErrorText(error), 'error'),
      onSettled: () => setIsCancelOpen(false),
    })
  }

  const cancelButton = (label: string) =>
    !canCancel ? (
      // Бекенд однаково відповів би 409 (README бекенду, DELETE /projects/{id}/my-request)
      <p data-testid="project-join-cancel-closed" className={hintClass}>
        {status?.status === 'accepted'
          ? CANCEL_CLOSED_TEXT
          : 'Скасувати вже не можна'}
      </p>
    ) : (
      <button
        type="button"
        data-testid="project-join-cancel"
        onClick={() => setIsCancelOpen(true)}
        disabled={cancelJoinRequest.isPending}
        className={linkButtonClass}
      >
        {label}
      </button>
    )

  const content = (() => {
    if (isLoading) {
      return <div aria-hidden="true" className={skeletonClass} />
    }
    switch (status?.status) {
      case 'pending':
        return (
          <>
            <p
              data-testid="project-join"
              data-state="pending"
              className={`${pillClass} ${waitingClass}`}
            >
              <img src={clockIcon} alt="" width={iconSize} height={iconSize} />
              Запит очікує
            </p>
            {cancelButton('Скасувати запит')}
          </>
        )
      case 'accepted':
        return (
          <>
            <p
              data-testid="project-join"
              data-state="member"
              className={`${pillClass} bg-success text-black`}
            >
              <img
                src={memberCheckIcon}
                alt=""
                width={iconSize + 2}
                height={iconSize + 2}
              />
              Ви учасник
            </p>
            {cancelButton('Скасувати участь')}
          </>
        )
      case 'rejected': {
        // Без часу повторної заявки (ігнор, проєкт почався) — лише «Запит відхилено»
        if (Number.isFinite(reapplyAt) && reapplyAt <= now) {
          return (
            <button
              type="button"
              data-testid="project-join"
              data-state="reapply"
              onClick={openModal}
              className={buttonClass}
            >
              Подати знову
            </button>
          )
        }
        return (
          <>
            <p
              data-testid="project-join"
              data-state="rejected"
              className={`${pillClass} ${waitingClass}`}
            >
              Запит відхилено
            </p>
            {Number.isFinite(reapplyAt) && (
              <p className={hintClass}>
                Подати знову можна через{' '}
                {formatRetryAfter(Math.ceil((reapplyAt - now) / 1000))}
              </p>
            )}
          </>
        )
      }
      // Заявки немає або волонтер її скасував
      default:
        return (
          <button
            type="button"
            data-testid="project-join"
            data-state="default"
            onClick={openModal}
            className={buttonClass}
          >
            Приєднатись
          </button>
        )
    }
  })()

  return (
    <div className={wrapClass}>
      {content}
      {isModalOpen && (
        <JoinRequestModal
          title="Запит на участь у проєкті"
          subtitle={projectTitle}
          isSubmitting={createJoinRequest.isPending}
          error={createJoinRequest.error}
          describeError={projectJoinErrorText}
          note={PROJECT_CANCEL_RULES}
          onSubmit={handleSubmit}
          onClose={() => setIsModalOpen(false)}
        />
      )}
      {isCancelOpen && (
        <ConfirmDialog
          title={
            status?.status === 'accepted'
              ? 'Скасувати участь?'
              : 'Скасувати запит?'
          }
          confirmLabel={
            status?.status === 'accepted'
              ? 'Скасувати участь'
              : 'Скасувати запит'
          }
          pendingLabel="Скасування…"
          cancelLabel="Ні, залишити"
          isPending={cancelJoinRequest.isPending}
          onConfirm={handleCancel}
          onCancel={() => setIsCancelOpen(false)}
        >
          {status?.status === 'accepted'
            ? `Ви більше не будете учасником проєкту «${projectTitle}», а ваше місце звільниться.`
            : `Запит на участь у проєкті «${projectTitle}» буде скасовано.`}
        </ConfirmDialog>
      )}
    </div>
  )
}
