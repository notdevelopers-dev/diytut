import { useToast } from '@/components/feedback'
import { useAnswerInvitation } from '@/features/organizations/hooks'
import { getApiErrorMessage } from '@/lib/errors'
import type { OrganizationInvitation } from '@/types/organization'

/**
 * Запрошення до організації на її публічній сторінці: сюди веде сповіщення
 * organization_invitation_received. Прийняття одразу робить користувача учасником з
 * роллю із запрошення; відхилення лише закриває запрошення.
 */
export const InvitationBanner = ({
  invitation,
}: {
  invitation: OrganizationInvitation
}) => {
  const { showToast } = useToast()
  const answer = useAnswerInvitation({
    onAnswered: (answered) =>
      showToast(
        answered.status === 'accepted'
          ? `Ви тепер учасник організації «${answered.organization.name}»`
          : 'Запрошення відхилено',
      ),
    // Тостом, а не в банері: якщо запрошення відкликали (409), банер зникне разом з ним
    onFailed: (error) =>
      showToast(
        getApiErrorMessage(error, 'Не вдалося відповісти на запрошення'),
        'error',
      ),
  })
  const pendingStatus = answer.isPending ? answer.variables?.status : undefined

  const respond = (status: 'accepted' | 'declined') => {
    if (answer.isPending) return
    answer.mutate({ invitationId: invitation.id, status })
  }

  return (
    <div
      data-testid="invitation-banner"
      className="mb-4 flex flex-col gap-3 rounded-[5px] border-2 border-main bg-[#F3F8FF] p-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-col gap-0.5 text-sm text-black">
        <p className="font-medium">Організація запрошує вас до своєї команди</p>
        <p className="text-xs text-[#5F6F82]">
          Роль після вступу: «{invitation.role_name ?? 'Учасник'}». Вийти з
          організації можна будь-коли.
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={() => respond('declined')}
          aria-disabled={answer.isPending}
          className="h-8 cursor-pointer rounded-[5px] border border-main bg-white px-4 text-sm text-black hover:bg-[#DCECFF] aria-disabled:cursor-wait aria-disabled:opacity-60"
        >
          {pendingStatus === 'declined' ? 'Відхиляємо…' : 'Відхилити'}
        </button>
        <button
          type="button"
          onClick={() => respond('accepted')}
          aria-disabled={answer.isPending}
          className="h-8 cursor-pointer rounded-[5px] bg-main px-4 text-sm text-black hover:bg-main-hover aria-disabled:cursor-wait aria-disabled:opacity-60"
        >
          {pendingStatus === 'accepted' ? 'Приєднуємося…' : 'Прийняти'}
        </button>
      </div>
    </div>
  )
}
