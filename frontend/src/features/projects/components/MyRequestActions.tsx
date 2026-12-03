import { useEffect, useState } from 'react'
import { useToast } from '@/components/feedback'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { JoinRequestModal } from '@/features/organizations/components/JoinRequestModal'
import {
  useCancelProjectJoinRequest,
  useCreateProjectJoinRequest,
} from '@/features/projects/hooks'
import {
  PROJECT_CANCEL_RULES,
  projectCancelErrorText,
  projectJoinErrorText,
} from '@/features/projects/utils'
import type {
  MyProjectJoinRequest,
  ProjectJoinRequestStatus,
} from '@/types/project'

/** Поточний час щосекунди, поки не настав момент `target` (для зворотного відліку) */
const useCountdownNow = (target: number) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!Number.isFinite(target) || target <= now) return
    const timer = setTimeout(() => setNow(Date.now()), 1000)
    return () => clearTimeout(timer)
  }, [target, now])
  return now
}

/** Найбільша затримка setTimeout (~24,8 доби); довший дедлайн перевіряємо повторно */
const MAX_TIMEOUT_MS = 2 ** 31 - 1

/** Чи настав момент `iso`: один таймер на цей момент, а не щосекундне оновлення */
const useIsPast = (iso: string | null) => {
  const target = iso ? Date.parse(iso) : NaN
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!Number.isFinite(target) || target <= now) return
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(target - now + 100, MAX_TIMEOUT_MS),
    )
    return () => clearTimeout(timer)
  }, [target, now])
  return Number.isFinite(target) && target <= now
}

/** 86 400 с → «1 д 00:00:00», 3 599 с → «00:59:59» */
const formatCountdown = (seconds: number) => {
  const days = Math.floor(seconds / 86400)
  const rest = seconds % 86400
  const clock = [
    Math.floor(rest / 3600),
    Math.floor((rest % 3600) / 60),
    rest % 60,
  ]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
  return days > 0 ? `${days} д ${clock}` : clock
}

/** Сьогоднішній день за київським часом у вигляді YYYY-MM-DD, як starts_on */
const kyivToday = (now: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(now)

/** Кнопки дій однакового розміру: текст уміщається й стоїть по центру */
const actionButton =
  'mx-auto flex h-7 w-[148px] cursor-pointer items-center justify-center rounded-[5px] text-sm whitespace-nowrap text-black transition-colors'
const outlineButton = `${actionButton} border border-[#E14848] bg-white hover:bg-[#E14848]/10 disabled:cursor-wait`

interface MyRequestActionsProps {
  request: MyProjectJoinRequest
  /** Остання заявка на цей проєкт (з GET /projects/my-request-statuses) */
  latest?: ProjectJoinRequestStatus
}

/**
 * Дії в рядку «Мої заявки» за макетом Figma: скасувати заявку чи участь, відлік до
 * повторної заявки або «Подати знову». Лише для останньої заявки на проєкт: старіші
 * лишаються історією.
 */
export const MyRequestActions = ({
  request,
  latest,
}: MyRequestActionsProps) => {
  const { project } = request
  const { showToast } = useToast()
  const [isCancelOpen, setIsCancelOpen] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const cancelRequest = useCancelProjectJoinRequest(project.id)
  const createRequest = useCreateProjectJoinRequest(project.id)
  const reapplyAt = latest?.can_reapply_at
    ? Date.parse(latest.can_reapply_at)
    : NaN
  const now = useCountdownNow(reapplyAt)
  // Схвалену заявку скасувати можна до cancel_deadline (issue #58): кнопка зникає саме тоді
  const isCancelDeadlinePast = useIsPast(request.cancel_deadline)

  if (latest?.id !== request.id) return null
  // На завершений чи скасований проєкт заявки вже не змінити
  if (project.status !== 'published') return null

  const handleCancel = () => {
    cancelRequest.mutate(undefined, {
      onSuccess: () =>
        showToast(
          request.status === 'accepted'
            ? 'Участь скасовано'
            : 'Запит скасовано',
        ),
      onError: (error) => showToast(projectCancelErrorText(error), 'error'),
      onSettled: () => setIsCancelOpen(false),
    })
  }

  const handleReapply = (message: string) => {
    createRequest.mutate(message, {
      onSuccess: () => {
        setIsModalOpen(false)
        showToast('Запит на участь надіслано')
      },
    })
  }

  if (request.status === 'pending' || request.status === 'accepted') {
    // Після початку події бекенд не дає скасувати (409). Точний час видно лише
    // прийнятим; решті — день події: якщо він уже минув, подія точно почалася
    const startsAt = project.starts_at ? Date.parse(project.starts_at) : NaN
    if (Number.isFinite(startsAt) && startsAt <= now) return null
    if (project.starts_on && project.starts_on < kyivToday(now)) return null
    const isAccepted = request.status === 'accepted'
    // Бекенд однаково відповів би 409 (README бекенду, DELETE /projects/{id}/my-request)
    if (!request.can_cancel || isCancelDeadlinePast) {
      return isAccepted ? (
        <p
          data-testid="my-request-cancel-closed"
          className="text-center text-xs text-[#5F6F82]"
        >
          До початку менше години: скасувати участь уже не можна
        </p>
      ) : null
    }
    return (
      <>
        <button
          type="button"
          data-testid="my-request-cancel"
          onClick={() => setIsCancelOpen(true)}
          disabled={cancelRequest.isPending}
          className={outlineButton}
        >
          {isAccepted ? 'Скасувати участь' : 'Скасувати заявку'}
        </button>
        {isCancelOpen && (
          <ConfirmDialog
            title={isAccepted ? 'Скасувати участь?' : 'Скасувати заявку?'}
            confirmLabel="Підтвердити скасування"
            pendingLabel="Скасування…"
            cancelLabel="Залишити заявку"
            isPending={cancelRequest.isPending}
            onConfirm={handleCancel}
            onCancel={() => setIsCancelOpen(false)}
          >
            Ви точно впевнені, що хочете скасувати заявку на «{project.title}»?
            Організатор отримає сповіщення про зміну ваших планів.
          </ConfirmDialog>
        )}
      </>
    )
  }

  // Відхилена: без часу повторної заявки (ігнор, проєкт почався) — дій немає
  if (request.status !== 'rejected' || !Number.isFinite(reapplyAt)) return null

  if (reapplyAt > now) {
    return (
      <div data-testid="my-request-countdown" className="text-center text-sm">
        <p className="text-xs whitespace-nowrap text-black">
          Повторна заявка через:
        </p>
        <p className="mx-auto mt-0.5 flex h-6 w-fit items-center rounded-[5px] bg-[#C2D4EA] px-3 tabular-nums">
          {formatCountdown(Math.ceil((reapplyAt - now) / 1000))}
        </p>
      </div>
    )
  }

  return (
    <>
      <button
        type="button"
        data-testid="my-request-reapply"
        onClick={() => {
          createRequest.reset()
          setIsModalOpen(true)
        }}
        className={`${actionButton} bg-main hover:bg-main-hover`}
      >
        Подати знову
      </button>
      {isModalOpen && (
        <JoinRequestModal
          title="Запит на участь у проєкті"
          subtitle={project.title}
          isSubmitting={createRequest.isPending}
          error={createRequest.error}
          describeError={projectJoinErrorText}
          note={PROJECT_CANCEL_RULES}
          onSubmit={handleReapply}
          onClose={() => setIsModalOpen(false)}
        />
      )}
    </>
  )
}
