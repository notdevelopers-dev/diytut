import { useState } from 'react'
import circlePlusIcon from '@/assets/icons/organization/circle-plus.svg'
import { ConfirmDialog } from '@/components/ui'
import { UserAvatar } from '@/components/ui/UserAvatar'
import {
  useCreateOrganizationInvitation,
  useOrganizationInvitations,
  useRevokeOrganizationInvitation,
} from '@/features/organizations/hooks'
import { isOwnerRole } from '@/features/organizations/permissions'
import {
  apiErrorField,
  formatApiErrors,
  getApiErrorMessage,
  getApiErrors,
  getApiFieldErrors,
} from '@/lib/errors'
import type {
  OrganizationInvitation,
  OrganizationRole,
} from '@/types/organization'
import { InfoPill } from './shared'

const inviteeName = (invitation: OrganizationInvitation) =>
  [invitation.user.first_name, invitation.user.last_name]
    .filter(Boolean)
    .join(' ') || 'Користувач'

const invitedDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

type Notice = { tone: 'success' | 'error'; text: string }

/** Підписи полів форми для загальних помилок pydantic (`missing`, `string_too_long`) */
const INVITE_FIELDS = { login: 'Пошта чи нікнейм', role_id: 'Роль' }

/**
 * Запрошення до організації (для тих, хто має manage_members): кнопка «Запросити
 * учасників» з діалогом (пошта чи нікнейм і, з правом assign_roles, роль) і список
 * запрошень, на які ще не відповіли, з відкликанням. Запрошений приймає запрошення на
 * сторінці організації, куди веде його сповіщення.
 */
export const InvitationsPanel = ({
  organizationId,
  canAssignRoles,
  assignableRoles,
  isRoleAboveMe,
  disabledReason,
  onNotice,
}: {
  organizationId: number
  canAssignRoles: boolean
  /** Ролі, які поточний користувач може дати (без власника й ролей, вищих за його) */
  assignableRoles: OrganizationRole[]
  /** Чи має роль права, яких немає в поточного користувача: таке запрошення він не відкличе */
  isRoleAboveMe: (roleId: number) => boolean
  /** Чому запрошувати зараз не можна (заблокована чи несхвалена організація) */
  disabledReason: string | null
  onNotice: (notice: Notice) => void
}) => {
  const {
    data,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useOrganizationInvitations(organizationId, true)
  const invitations = data?.items ?? []
  const create = useCreateOrganizationInvitation(organizationId)
  const revoke = useRevokeOrganizationInvitation(organizationId)

  const [isOpen, setIsOpen] = useState(false)
  const [login, setLogin] = useState('')
  const [roleId, setRoleId] = useState<number | null>(null)
  const [revoking, setRevoking] = useState<OrganizationInvitation | null>(null)

  // Помилки полів — під полями (роль — лише коли її поле видно), решта — над кнопками
  const fieldErrors = create.error
    ? getApiFieldErrors(create.error)
    : ({} as Partial<Record<string, string>>)
  const loginError = fieldErrors.login
  const roleError = canAssignRoles ? fieldErrors.role_id : undefined
  const shownFields = new Set<string>()
  if (loginError) shownFields.add('login')
  if (roleError) shownFields.add('role_id')
  const formError = !create.error
    ? null
    : shownFields.size > 0
      ? (formatApiErrors(
          getApiErrors(create.error).filter((item) => {
            const field = apiErrorField(item)
            return !(field && shownFields.has(field))
          }),
          { fields: INVITE_FIELDS },
        ) ?? null)
      : getApiErrorMessage(create.error, 'Не вдалося надіслати запрошення', {
          fields: INVITE_FIELDS,
        })

  const open = () => {
    create.reset()
    setLogin('')
    setRoleId(null)
    setIsOpen(true)
  }

  const submit = () => {
    const value = login.trim()
    if (!value || create.isPending) return
    create.mutate(
      { login: value, roleId },
      {
        onSuccess: (invitation) => {
          setIsOpen(false)
          onNotice({
            tone: 'success',
            text: `${inviteeName(invitation)} отримає запрошення в сповіщеннях`,
          })
        },
      },
    )
  }

  const confirmRevoke = () => {
    if (!revoking) return
    revoke.mutate(revoking.id, {
      onSuccess: () => {
        onNotice({
          tone: 'success',
          text: `Запрошення для ${inviteeName(revoking)} відкликано`,
        })
        setRevoking(null)
      },
      onError: (error) => {
        onNotice({
          tone: 'error',
          text: getApiErrorMessage(error, 'Не вдалося відкликати запрошення'),
        })
        setRevoking(null)
      },
    })
  }

  return (
    <>
      {(invitations.length > 0 || isError) && (
        <div
          data-testid="pending-invitations"
          className="flex flex-col gap-2 rounded-[5px] border-2 border-dashed border-[#DCECFF] p-3"
        >
          <h3 className="text-sm font-medium text-black">
            Запрошення без відповіді
            {data && data.total > 0 && (
              <span className="ml-1 text-[#5F6F82]">({data.total})</span>
            )}
          </h3>
          {isError ? (
            <p className="text-sm text-black">
              Не вдалося завантажити запрошення.{' '}
              <button
                type="button"
                onClick={() => void refetch()}
                className="cursor-pointer text-black underline"
              >
                Спробувати знову
              </button>
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {invitations.map((invitation) => {
                const revokeBlockedReason =
                  disabledReason ??
                  (invitation.role_id !== null &&
                  isRoleAboveMe(invitation.role_id)
                    ? 'У ролі із запрошення є права, яких немає у вас'
                    : null)
                return (
                  <li
                    key={invitation.id}
                    data-testid="pending-invitation"
                    className="flex flex-wrap items-center gap-x-4 gap-y-2"
                  >
                    <div className="flex min-w-0 items-center gap-2 sm:w-[260px]">
                      <UserAvatar userId={invitation.user.id} size={36} />
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-sm text-black">
                          {inviteeName(invitation)}
                        </span>
                        {invitation.user.nickname && (
                          <span className="truncate text-xs text-[#5F6F82]">
                            @{invitation.user.nickname}
                          </span>
                        )}
                      </div>
                    </div>
                    <InfoPill className="h-6 text-xs">
                      {invitation.role_name ?? 'Учасник'}
                    </InfoPill>
                    <span className="text-xs text-[#5F6F82]">
                      запрошено{' '}
                      {invitedDate.format(new Date(invitation.created_at))}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRevoking(invitation)}
                      disabled={Boolean(revokeBlockedReason)}
                      title={revokeBlockedReason ?? undefined}
                      className="ml-auto h-7 cursor-pointer rounded-[5px] border border-main bg-white px-3 text-sm text-black hover:bg-[#DCECFF] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Відкликати
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {hasNextPage && (
            <button
              type="button"
              onClick={() => void fetchNextPage()}
              disabled={isFetchingNextPage}
              className="mx-auto h-7 cursor-pointer rounded-[5px] bg-main px-4 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
            >
              {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
            </button>
          )}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={open}
          disabled={Boolean(disabledReason)}
          title={disabledReason ?? undefined}
          data-testid="invite-members"
          className="flex h-8 w-fit cursor-pointer items-center gap-2 rounded-[5px] bg-[#DCECFF] px-3 text-base text-black transition hover:bg-[#C9E0FB] disabled:cursor-not-allowed disabled:opacity-70"
        >
          <img src={circlePlusIcon} alt="" width={19} height={19} />
          Запросити учасників
        </button>
      </div>

      {isOpen && (
        <ConfirmDialog
          title="Запросити до організації"
          confirmLabel="Надіслати запрошення"
          pendingLabel="Надсилаємо…"
          tone="primary"
          isPending={create.isPending}
          onConfirm={submit}
          onCancel={() => setIsOpen(false)}
        >
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
            className="flex flex-col gap-3"
          >
            <label className="flex flex-col gap-1">
              <span className="text-sm text-black">Пошта чи нікнейм</span>
              <input
                type="text"
                value={login}
                onChange={(e) => {
                  setLogin(e.target.value)
                  if (create.error) create.reset()
                }}
                placeholder="volunteer@example.com або @nickname"
                autoComplete="off"
                maxLength={320}
                aria-invalid={Boolean(loginError)}
                aria-describedby={loginError ? 'invite-login-error' : undefined}
                className="h-9 rounded-[5px] border border-main bg-white px-2 text-sm text-black focus:ring-2 focus:ring-main focus:outline-none aria-[invalid=true]:border-[#E14848]"
              />
              {loginError && (
                <span
                  id="invite-login-error"
                  role="alert"
                  className="text-xs text-[#B42318]"
                >
                  {loginError}
                </span>
              )}
            </label>

            {canAssignRoles && (
              <label className="flex flex-col gap-1">
                <span className="text-sm text-black">Роль</span>
                <select
                  value={roleId ?? ''}
                  onChange={(e) =>
                    setRoleId(e.target.value ? Number(e.target.value) : null)
                  }
                  className="h-9 rounded-[5px] border border-main bg-white px-2 text-sm text-black focus:ring-2 focus:ring-main focus:outline-none"
                >
                  <option value="">Учасник (без прав)</option>
                  {assignableRoles
                    .filter(
                      (role) =>
                        !isOwnerRole(role) && role.system_key !== 'member',
                    )
                    .map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name}
                      </option>
                    ))}
                </select>
                {roleError && (
                  <span role="alert" className="text-xs text-[#B42318]">
                    {roleError}
                  </span>
                )}
              </label>
            )}

            {formError && (
              <span
                role="alert"
                className="rounded-[5px] bg-[#E14848]/15 px-2 py-1 text-xs text-black"
              >
                {formError}
              </span>
            )}

            <span className="text-xs text-[#5F6F82]">
              Запросити можна лише зареєстрованого користувача. Він отримає
              сповіщення і стане учасником, коли прийме запрошення.
            </span>
          </form>
        </ConfirmDialog>
      )}

      {revoking && (
        <ConfirmDialog
          title="Відкликати запрошення?"
          confirmLabel="Відкликати"
          pendingLabel="Відкликаємо…"
          isPending={revoke.isPending}
          onConfirm={confirmRevoke}
          onCancel={() => setRevoking(null)}
        >
          {inviteeName(revoking)} більше не зможе прийняти це запрошення.
        </ConfirmDialog>
      )}
    </>
  )
}
