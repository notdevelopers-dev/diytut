import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import facePlusIcon from '@/assets/icons/organization/face-plus.svg'
import { ConfirmDialog } from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import {
  useAssignMemberRole,
  useLeaveOrganization,
  useOrganizationMembers,
  useOrganizationRoles,
  useRemoveOrganizationMember,
  useTransferOwnership,
} from '@/features/organizations/hooks'
import {
  formatPermissionList,
  isOwnerRole,
  isWithinPermissions,
  lostPermissions,
  roleTone,
} from '@/features/organizations/permissions'
import { useActiveOrganization } from '@/features/users/profileMode'
import { useDebounce } from '@/hooks/useDebounce'
import { getApiErrorMessage } from '@/lib/errors'
import type { OrganizationMember } from '@/types/organization'
import { hasOrgPermission } from '@/types/organization'
import { MemberActionsMenu } from './MemberActionsMenu'
import type { MemberAction } from './MemberActionsMenu'
import { InvitationsPanel } from './InvitationsPanel'
import { InfoPill, SearchField, SectionTitle } from './shared'
import { UserAvatar } from '@/components/ui/UserAvatar'

const memberName = (member: OrganizationMember) =>
  [member.user.first_name, member.user.last_name].filter(Boolean).join(' ') ||
  'Учасник'

type Notice = { tone: 'success' | 'error'; text: string }
type Dialog =
  | { kind: 'role'; member: OrganizationMember }
  | { kind: 'remove'; member: OrganizationMember }
  | { kind: 'transfer'; member: OrganizationMember }
  | { kind: 'leave' }

const joinedDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

/** Картка учасника за макетом Figma («Учасники організації»); контактів бекенд не віддає */
const MemberCard = ({
  member,
  cityName,
  canViewCard,
  isMe,
  actions,
}: {
  member: OrganizationMember
  cityName?: string
  canViewCard: boolean
  isMe: boolean
  actions: MemberAction[]
}) => {
  const name = memberName(member)
  const subtitle = [
    member.user.nickname ? `@${member.user.nickname}` : null,
    cityName,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <li
      data-testid="member-card"
      className="relative flex flex-col gap-3 rounded-[5px] border-2 border-[#DCECFF] bg-white p-3 sm:flex-row sm:items-center sm:gap-6"
    >
      <div className="flex min-w-0 items-center gap-2 sm:w-[260px] sm:shrink-0">
        <UserAvatar userId={member.user.id} size={54} />
        <div className="flex min-w-0 flex-col gap-1">
          <InfoPill className="h-6 text-sm font-medium">
            {name}
            {isMe && <span className="ml-1 text-[#5F6F82]">(ви)</span>}
          </InfoPill>
          <InfoPill className="h-5 text-xs">{subtitle || '—'}</InfoPill>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <span
          data-testid="member-role"
          title={member.role_name}
          className={`block h-8 w-[165px] truncate rounded-[5px] px-2 text-center text-base leading-8 text-black ${roleTone(member)}`}
        >
          {member.role_name}
        </span>
        <span className="flex items-center gap-2 text-xs text-black">
          Приєднався
          <InfoPill className="h-5 text-[13px]">
            {joinedDate.format(new Date(member.joined_at))}
          </InfoPill>
        </span>
      </div>

      {/* Картку волонтера бачать ті, хто розглядає заявки (SCRUM-154) */}
      {canViewCard && (
        <Link
          to={`/volunteers/${member.user.id}`}
          data-testid="member-view"
          className="flex h-7 w-fit shrink-0 items-center rounded-[5px] border border-main bg-white px-3 text-sm text-black no-underline hover:bg-[#DCECFF] sm:ml-auto"
        >
          Переглянути
        </Link>
      )}

      {/* Роль, видалення, вихід (SCRUM-165) */}
      <MemberActionsMenu
        memberName={name}
        actions={actions}
        className={`!absolute top-3 right-3 shrink-0 sm:!static ${
          canViewCard ? '' : 'sm:ml-auto'
        }`}
      />
    </li>
  )
}

/**
 * Учасники організації за макетом Figma: список з GET /organizations/{id}/members з
 * пошуком (на бекенді) і «Показати ще». Ті, хто розглядає заявки, відкривають картку
 * учасника (SCRUM-154). Меню «…» (SCRUM-165): змінити роль, видалити учасника, вийти з
 * організації. Доступність дій повторює перевірки бекенду за правами поточного користувача
 * («не вище за себе»); ролі вантажаться одним запитом на весь список.
 */
export const MembersSection = ({
  organizationId,
  canReview,
  requestsCount,
}: {
  organizationId: number | undefined
  canReview: boolean
  requestsCount: number
}) => {
  const [search, setSearch] = useState('')
  const query = useDebounce(search.trim(), 400)
  const {
    data,
    isLoading,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isPlaceholderData,
  } = useOrganizationMembers(organizationId, query)
  const { cities } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((c) => [c.id, c.name])),
    [cities],
  )
  const members = data?.items ?? []

  const navigate = useNavigate()
  const { user } = useAuth()
  const { organization: membership, organizations } = useActiveOrganization()
  const { data: roles } = useOrganizationRoles(organizationId)
  const assignRole = useAssignMemberRole(organizationId ?? 0)
  const removeMember = useRemoveOrganizationMember(organizationId ?? 0)
  const transferOwnership = useTransferOwnership(organizationId ?? 0)
  const hasOtherOrganizations = organizations.some(
    (org) => org.id !== organizationId,
  )
  const leave = useLeaveOrganization(() =>
    navigate(hasOtherOrganizations ? '/organization/dashboard' : '/profile', {
      replace: true,
    }),
  )
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const myPermissions = membership?.permissions ?? []
  const isBlocked = membership?.status === 'blocked'
  const canAssign = hasOrgPermission(membership, 'assign_roles')
  const canRemove = hasOrgPermission(membership, 'manage_members')
  const amOwner = membership?.role === 'owner'
  const assignableRoles = (roles ?? []).filter(
    (role) =>
      !isOwnerRole(role) &&
      isWithinPermissions(role.permissions, myPermissions),
  )
  // Запрошення з такою роллю відкликати не можна, як і видалити такого учасника. Поки ролі
  // не завантажено, кнопку не вимикаємо: перевіряє й бекенд
  const isRoleAboveMe = (roleId: number) => {
    const role = roles?.find((r) => r.id === roleId)
    return role ? !isWithinPermissions(role.permissions, myPermissions) : false
  }

  /** Перша причина, з якої дію не можна виконати, або null */
  const firstReason = (...checks: [boolean, string][]) =>
    checks.find(([failed]) => failed)?.[1] ?? null

  const actionsFor = (member: OrganizationMember): MemberAction[] => {
    const isMe = String(member.user_id) === user?.id
    const isOwner = member.role === 'owner'
    const isAbove = !isWithinPermissions(member.permissions, myPermissions)
    const changeRole: MemberAction = {
      key: 'role',
      label: 'Змінити роль',
      disabledReason: firstReason(
        [isOwner, 'Роль власника не змінюється'],
        [!canAssign, 'Потрібне право «Керувати ролями»'],
        [isBlocked, 'Організацію заблоковано'],
        [isAbove, 'У учасника є права, яких немає у вас'],
      ),
      onSelect: () => {
        setNotice(null)
        setSelectedRoleId(member.role_id)
        setDialog({ kind: 'role', member })
      },
    }
    if (isMe) {
      return [
        changeRole,
        {
          key: 'leave',
          label: 'Вийти з організації',
          tone: 'danger',
          disabledReason: isOwner
            ? 'Спершу передайте власність іншому учаснику: меню «…» біля нього'
            : null,
          onSelect: () => {
            setNotice(null)
            setDialog({ kind: 'leave' })
          },
        },
      ]
    }
    return [
      changeRole,
      {
        key: 'remove',
        label: 'Видалити з організації',
        tone: 'danger',
        disabledReason: firstReason(
          [isOwner, 'Власника не можна видалити'],
          [!canRemove, 'Потрібне право «Керувати учасниками»'],
          [isBlocked, 'Організацію заблоковано'],
          [isAbove, 'У учасника є права, яких немає у вас'],
        ),
        onSelect: () => {
          setNotice(null)
          setDialog({ kind: 'remove', member })
        },
      },
      // Передати власність може лише власник; іншим цей пункт ні до чого
      ...(amOwner
        ? [
            {
              key: 'transfer',
              label: 'Передати власність',
              disabledReason: isBlocked ? 'Організацію заблоковано' : null,
              onSelect: () => {
                setNotice(null)
                setDialog({ kind: 'transfer', member })
              },
            } satisfies MemberAction,
          ]
        : []),
    ]
  }

  const failWith = (fallback: string) => (error: unknown) => {
    setNotice({ tone: 'error', text: getApiErrorMessage(error, fallback) })
    setDialog(null)
  }

  // Призначаючи собі іншу роль, користувач може втратити права: попереджаємо в діалозі
  const selectedRole = roles?.find((r) => r.id === selectedRoleId)
  const selfLost =
    dialog?.kind === 'role' &&
    String(dialog.member.user_id) === user?.id &&
    selectedRole
      ? lostPermissions(myPermissions, selectedRole.permissions)
      : []

  const confirmDialog = () => {
    if (!dialog) return
    if (dialog.kind === 'role') {
      const role = roles?.find((r) => r.id === selectedRoleId)
      if (!role || role.id === dialog.member.role_id) {
        setDialog(null)
        return
      }
      assignRole.mutate(
        { userId: dialog.member.user_id, roleId: role.id },
        {
          onSuccess: () => {
            setNotice({
              tone: 'success',
              text: `${memberName(dialog.member)}: тепер роль «${role.name}»`,
            })
            setDialog(null)
          },
          onError: failWith('Не вдалося змінити роль'),
        },
      )
    } else if (dialog.kind === 'remove') {
      removeMember.mutate(dialog.member.user_id, {
        onSuccess: () => {
          setNotice({
            tone: 'success',
            text: `${memberName(dialog.member)} більше не учасник організації`,
          })
          setDialog(null)
        },
        onError: failWith('Не вдалося видалити учасника'),
      })
    } else if (dialog.kind === 'transfer') {
      transferOwnership.mutate(dialog.member.user_id, {
        onSuccess: () => {
          setNotice({
            tone: 'success',
            text: `${memberName(dialog.member)} тепер власник організації, а ви — адміністратор`,
          })
          setDialog(null)
        },
        onError: failWith('Не вдалося передати власність'),
      })
    } else if (organizationId) {
      leave.mutate(organizationId, {
        onError: failWith('Не вдалося вийти з організації'),
      })
    }
  }
  const isDialogPending =
    assignRole.isPending ||
    removeMember.isPending ||
    transferOwnership.isPending ||
    leave.isPending

  return (
    <section aria-label="Учасники організації" className="flex flex-col">
      <SectionTitle>Учасники організації</SectionTitle>

      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-3 py-4">
        {/* Пошук ліворуч, «Вхідні запити» праворуч — як у макеті */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Пошук учасника"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/organization/roles"
              className="flex h-8 w-fit shrink-0 items-center rounded-[5px] border border-main bg-white px-3 text-base text-black no-underline transition hover:bg-[#F3F8FF]"
            >
              Ролі й права
            </Link>
            {canReview && (
              <Link
                to="/organization/dashboard?tab=requests"
                className="relative flex h-8 w-fit shrink-0 items-center gap-2 rounded-[5px] bg-info px-3 text-base text-black no-underline transition hover:brightness-95 sm:w-[222px]"
              >
                <img src={facePlusIcon} alt="" width={20} height={20} />
                Вхідні запити
                {requestsCount > 0 && (
                  <span className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#E14848] px-1 text-[11px] text-white">
                    {requestsCount}
                  </span>
                )}
              </Link>
            )}
          </div>
        </div>

        {notice && (
          <p
            role={notice.tone === 'error' ? 'alert' : 'status'}
            className={`rounded-[5px] px-3 py-2 text-sm text-black ${
              notice.tone === 'success' ? 'bg-[#B5F291]/60' : 'bg-[#E14848]/15'
            }`}
          >
            {notice.text}
          </p>
        )}

        {isLoading ? (
          <ul className="flex animate-pulse flex-col gap-5" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <li key={i} className="h-[84px] rounded-[5px] bg-[#DCECFF]" />
            ))}
          </ul>
        ) : isError ? (
          <div className="rounded-[5px] border border-red-300 bg-red-50 p-4 text-center">
            <p className="mb-2 text-sm text-black">
              Не вдалося завантажити учасників
            </p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="cursor-pointer rounded-[5px] bg-main px-4 py-1.5 text-sm text-black hover:bg-main-hover"
            >
              Спробувати знову
            </button>
          </div>
        ) : members.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#8B99AA]">
            {query ? 'Нікого не знайдено' : 'Учасників поки немає'}
          </p>
        ) : (
          <>
            <ul
              className={`flex flex-col gap-5 ${isPlaceholderData ? 'opacity-60' : ''}`}
            >
              {members.map((member) => (
                <MemberCard
                  key={member.user_id}
                  member={member}
                  canViewCard={canReview}
                  isMe={String(member.user_id) === user?.id}
                  actions={actionsFor(member)}
                  cityName={
                    member.user.city_id !== null
                      ? cityNames.get(member.user.city_id)
                      : undefined
                  }
                />
              ))}
            </ul>
            {hasNextPage && (
              <button
                type="button"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="mx-auto h-8 cursor-pointer rounded-[5px] bg-main px-6 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
              >
                {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
              </button>
            )}
          </>
        )}

        {/* Запрошення (право «Керувати учасниками»): кнопка й запрошення без відповіді */}
        {canRemove && organizationId && (
          <InvitationsPanel
            organizationId={organizationId}
            canAssignRoles={canAssign}
            assignableRoles={assignableRoles}
            isRoleAboveMe={isRoleAboveMe}
            disabledReason={
              isBlocked
                ? 'Організацію заблоковано'
                : membership?.status !== 'approved'
                  ? 'Запрошувати можна після підтвердження організації'
                  : null
            }
            onNotice={setNotice}
          />
        )}
      </div>

      {dialog?.kind === 'role' && (
        <ConfirmDialog
          title={`Роль: ${memberName(dialog.member)}`}
          confirmLabel="Зберегти"
          pendingLabel="Збереження…"
          tone="primary"
          isPending={isDialogPending}
          onConfirm={confirmDialog}
          onCancel={() => setDialog(null)}
        >
          <span className="flex flex-col gap-2">
            <select
              aria-label="Нова роль"
              value={selectedRoleId ?? ''}
              onChange={(e) => setSelectedRoleId(Number(e.target.value))}
              disabled={isDialogPending || !roles}
              className="h-9 rounded-[5px] border border-main bg-white px-2 text-sm text-black focus:ring-2 focus:ring-main focus:outline-none"
            >
              {(roles ?? [])
                .filter((role) => !isOwnerRole(role))
                .map((role) => (
                  <option
                    key={role.id}
                    value={role.id}
                    disabled={!assignableRoles.includes(role)}
                  >
                    {role.name}
                    {assignableRoles.includes(role)
                      ? ''
                      : ' — має права, яких немає у вас'}
                  </option>
                ))}
            </select>
            {selfLost.length > 0 && (
              <span
                role="alert"
                className="rounded-[5px] bg-[#E14848]/15 px-2 py-1 text-xs text-black"
              >
                Це ваша роль: ви втратите права {formatPermissionList(selfLost)}
                . Повернути їх зможе лише учасник із правом «Керувати ролями».
              </span>
            )}
            <span className="text-xs text-[#5F6F82]">
              Учасник отримає сповіщення про нову роль. Права ролей —{' '}
              <Link to="/organization/roles" className="text-black underline">
                на сторінці ролей
              </Link>
              .
            </span>
          </span>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title="Видалити учасника?"
          confirmLabel="Видалити"
          pendingLabel="Видалення…"
          isPending={isDialogPending}
          onConfirm={confirmDialog}
          onCancel={() => setDialog(null)}
        >
          {memberName(dialog.member)} втратить доступ до кабінету організації й
          отримає сповіщення. Згодом може знову подати заявку на вступ.
        </ConfirmDialog>
      )}
      {dialog?.kind === 'transfer' && (
        <ConfirmDialog
          title="Передати власність?"
          confirmLabel="Передати"
          pendingLabel="Передаємо…"
          isPending={isDialogPending}
          onConfirm={confirmDialog}
          onCancel={() => setDialog(null)}
        >
          {memberName(dialog.member)} стане власником «{membership?.name}» і
          отримає всі права. Ви станете адміністратором: без прав керувати
          учасниками й ролями. Повернути власність зможе лише новий власник.
        </ConfirmDialog>
      )}
      {dialog?.kind === 'leave' && (
        <ConfirmDialog
          title="Вийти з організації?"
          confirmLabel="Вийти"
          pendingLabel="Вихід…"
          isPending={isDialogPending}
          onConfirm={confirmDialog}
          onCancel={() => setDialog(null)}
        >
          Ви втратите доступ до кабінету «{membership?.name}». Повернутися можна
          буде лише через нову заявку на вступ.
        </ConfirmDialog>
      )}
    </section>
  )
}
