import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { ConfirmDialog } from '@/components/ui'
import { SectionTitle } from '@/features/organizations/components/dashboard/shared'
import {
  useCreateOrganizationRole,
  useDeleteOrganizationRole,
  useOrganizationRoles,
  useUpdateOrganizationRole,
} from '@/features/organizations/hooks'
import {
  isOwnerRole,
  formatPermissionList,
  isWithinPermissions,
  lostPermissions,
  MAX_CUSTOM_ROLES,
  ORG_PERMISSIONS,
  PERMISSION_LABELS,
  roleTone,
} from '@/features/organizations/permissions'
import { useActiveOrganization } from '@/features/users/profileMode'
import { getApiErrorMessage } from '@/lib/errors'
import { pluralUk } from '@/lib/plural'
import type { OrgPermission, OrganizationRole } from '@/types/organization'
import { hasOrgPermission } from '@/types/organization'

const MAX_ROLE_NAME_LENGTH = 50

type Notice = { tone: 'success' | 'error'; text: string }

/** Форма ролі: назва й права. Права, яких немає в того, хто редагує, не видати */
const RoleForm = ({
  initial,
  actorPermissions,
  submitLabel,
  isPending,
  error,
  onSubmit,
  onCancel,
}: {
  initial?: OrganizationRole
  actorPermissions: OrgPermission[]
  submitLabel: string
  isPending: boolean
  error: string | null
  onSubmit: (role: { name: string; permissions: OrgPermission[] }) => void
  onCancel: () => void
}) => {
  const [name, setName] = useState(initial?.name ?? '')
  const [permissions, setPermissions] = useState<OrgPermission[]>(
    initial?.permissions ?? [],
  )
  const [nameError, setNameError] = useState<string | null>(null)

  const toggle = (key: OrgPermission) =>
    setPermissions((current) =>
      current.includes(key)
        ? current.filter((p) => p !== key)
        : [...current, key],
    )

  return (
    <form
      aria-label={initial ? `Зміна ролі ${initial.name}` : 'Нова роль'}
      className="flex flex-col gap-4 rounded-[5px] border border-main bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault()
        const trimmed = name.trim()
        if (!trimmed) {
          setNameError('Вкажіть назву ролі')
          return
        }
        setNameError(null)
        onSubmit({
          name: trimmed,
          // У порядку бекенду, як і у відповіді
          permissions: ORG_PERMISSIONS.map((p) => p.key).filter((key) =>
            permissions.includes(key),
          ),
        })
      }}
    >
      <label className="flex flex-col gap-1 text-sm text-black">
        Назва ролі
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={MAX_ROLE_NAME_LENGTH}
          disabled={isPending}
          aria-invalid={Boolean(nameError)}
          placeholder="Напр., Координатор"
          className={`h-9 rounded-[5px] border bg-white px-2 text-sm text-black focus:ring-2 focus:ring-main focus:outline-none ${
            nameError ? 'border-[#E14848]' : 'border-main'
          }`}
        />
        {nameError && (
          <span role="alert" className="text-xs font-medium text-[#E14848]">
            {nameError}
          </span>
        )}
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm text-black">Права</legend>
        {ORG_PERMISSIONS.map((permission) => {
          const isHeld = actorPermissions.includes(permission.key)
          const isChecked = permissions.includes(permission.key)
          // Право, якого немає в самого, не видати (бекенд відповість 403). Ролі з такими
          // правами сюди не потрапляють: їх змінювати не можна взагалі
          const isDisabled = isPending || !isHeld
          return (
            <label
              key={permission.key}
              title={isHeld ? undefined : 'Цього права немає у вас'}
              className={`flex items-start gap-2 rounded-[5px] px-2 py-1.5 text-sm ${
                isDisabled ? 'opacity-60' : 'cursor-pointer hover:bg-[#F3F8FF]'
              }`}
            >
              <input
                type="checkbox"
                checked={isChecked}
                disabled={isDisabled}
                onChange={() => toggle(permission.key)}
                className="mt-0.5 size-4 accent-main"
              />
              <span className="flex flex-col">
                <span className="text-black">{permission.label}</span>
                <span className="text-xs text-[#5F6F82]">
                  {permission.description}
                  {!isHeld && ' · цього права немає у вас'}
                </span>
              </span>
            </label>
          )
        })}
      </fieldset>

      {error && (
        <p role="alert" className="text-sm font-medium text-[#E14848]">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={isPending}
          className="h-9 rounded-[5px] bg-main px-4 text-sm font-medium text-black hover:brightness-95 disabled:opacity-50"
        >
          {isPending ? 'Збереження…' : submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={isPending}
          className="h-9 rounded-[5px] border border-main bg-white px-4 text-sm text-black hover:bg-[#F3F8FF]"
        >
          Скасувати
        </button>
      </div>
    </form>
  )
}

/**
 * Ролі й права організації (SCRUM-165, /organization/roles). Переглядати може кожен
 * учасник; створювати, змінювати й видаляти — з правом assign_roles і лише ролі, усі права
 * яких є в нього самого (так вирішує й бекенд). Макета ще немає (SCRUM-144), тож сторінка —
 * у стилі кабінету.
 */
export const OrganizationRolesPage = () => {
  const { organization: membership } = useActiveOrganization()
  const organizationId = membership?.id ?? 0
  const {
    data: roles,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useOrganizationRoles(membership?.id)
  const createRole = useCreateOrganizationRole(organizationId)
  const updateRole = useUpdateOrganizationRole(organizationId)
  const deleteRole = useDeleteOrganizationRole(organizationId)

  const [isCreating, setIsCreating] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<OrganizationRole | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  // Зміна власної ролі, що забирає права в самого користувача: чекає підтвердження
  const [selfChange, setSelfChange] = useState<{
    role: OrganizationRole
    changes: { name: string; permissions: OrgPermission[] }
    lost: OrgPermission[]
  } | null>(null)

  const actorPermissions = membership?.permissions ?? []
  const isBlocked = membership?.status === 'blocked'
  const canManage = hasOrgPermission(membership, 'assign_roles') && !isBlocked
  const customCount = roles?.filter((r) => r.system_key === null).length ?? 0
  const canCreateMore = customCount < MAX_CUSTOM_ROLES

  const saveRole = (
    roleId: number,
    changes: { name: string; permissions: OrgPermission[] },
  ) =>
    updateRole.mutate(
      { roleId, ...changes },
      {
        onSuccess: (updated) => {
          closeForm()
          setSelfChange(null)
          setNotice({
            tone: 'success',
            text: `Роль «${updated.name}» збережено`,
          })
        },
        onError: (error) => {
          setSelfChange(null)
          onError('Не вдалося зберегти роль')(error)
        },
      },
    )

  /** Чому роль не можна змінити (null — можна) */
  const lockReason = (role: OrganizationRole): string | null => {
    if (isOwnerRole(role)) return 'Роль власника має всі права й не змінюється'
    if (!isWithinPermissions(role.permissions, actorPermissions))
      return 'У ролі є права, яких немає у вас'
    return null
  }

  const startForm = (roleId: number | null) => {
    setNotice(null)
    setFormError(null)
    setIsCreating(roleId === null)
    setEditingId(roleId)
  }
  const closeForm = () => {
    setIsCreating(false)
    setEditingId(null)
    setFormError(null)
  }

  const onError = (fallback: string) => (error: unknown) =>
    setFormError(getApiErrorMessage(error, fallback))

  return (
    <div className="flex flex-col">
      <SectionTitle>Ролі й права</SectionTitle>

      <section
        aria-label="Ролі організації"
        className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-3 py-5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-1">
            <Link
              to="/organization/dashboard?tab=members"
              className="w-fit text-xs text-[#5F6F82] hover:text-black"
            >
              ← Учасники організації
            </Link>
            <h2 className="text-xl font-normal text-black">
              {membership?.name ?? 'Організація'}
            </h2>
          </div>
          {canManage && !isCreating && (
            <button
              type="button"
              onClick={() => startForm(null)}
              disabled={!canCreateMore}
              title={
                canCreateMore
                  ? undefined
                  : `Не більше ${MAX_CUSTOM_ROLES} власних ролей`
              }
              className="h-9 w-fit rounded-[5px] bg-main px-4 text-sm font-medium text-black hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              + Створити роль
            </button>
          )}
        </div>

        {!canManage && (
          <p className="rounded-[5px] border border-info bg-[#FFF8E6] px-3 py-2 text-sm text-black">
            {isBlocked
              ? 'Організацію заблоковано: змінювати ролі не можна.'
              : 'Ролі бачить кожен учасник. Створювати, змінювати й призначати їх можуть учасники з правом «Керувати ролями».'}
          </p>
        )}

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

        {isCreating && (
          <RoleForm
            actorPermissions={actorPermissions}
            submitLabel="Створити роль"
            isPending={createRole.isPending}
            error={formError}
            onCancel={closeForm}
            onSubmit={(role) =>
              createRole.mutate(role, {
                onSuccess: (created) => {
                  closeForm()
                  setNotice({
                    tone: 'success',
                    text: `Роль «${created.name}» створено`,
                  })
                },
                onError: onError('Не вдалося створити роль'),
              })
            }
          />
        )}

        {isLoading ? (
          <p className="py-8 text-center text-sm text-[#8B99AA]">
            Завантаження…
          </p>
        ) : !roles ? (
          // Велика помилка — лише коли ролей ще немає: невдале перечитування після зміни
          // не ховає вже показаних
          <RetryNotice
            message="Не вдалося завантажити ролі."
            onRetry={() => void refetch()}
            isRetrying={isFetching}
          />
        ) : (
          <>
            {isError && (
              <RetryNotice
                variant="inline"
                message="Не вдалося оновити список ролей."
                onRetry={() => void refetch()}
                isRetrying={isFetching}
              />
            )}
            <ul className="flex flex-col gap-3">
              {roles.map((role) => {
                const reason = lockReason(role)
                const isEditingThis = editingId === role.id
                const isCustom = role.system_key === null
                return (
                  <li
                    key={role.id}
                    data-testid="role-card"
                    className="flex flex-col gap-3 rounded-[5px] border-2 border-[#DCECFF] bg-white p-3"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex h-8 max-w-[260px] items-center truncate rounded-[5px] px-3 text-base text-black ${roleTone(role)}`}
                          >
                            {role.name}
                          </span>
                          <span className="text-xs text-[#5F6F82]">
                            {isCustom ? 'Власна роль' : 'Вбудована роль'} ·{' '}
                            {role.members_count}{' '}
                            {pluralUk(
                              role.members_count,
                              'учасник',
                              'учасники',
                              'учасників',
                            )}
                          </span>
                        </div>
                        {isOwnerRole(role) ? (
                          <p className="text-sm text-[#5F6F82]">
                            Усі права, зокрема й ті, що з’являться згодом.
                          </p>
                        ) : role.permissions.length === 0 ? (
                          <p className="text-sm text-[#5F6F82]">Без прав</p>
                        ) : (
                          <ul
                            aria-label={`Права ролі ${role.name}`}
                            className="flex flex-wrap gap-1.5"
                          >
                            {role.permissions.map((p) => (
                              <li
                                key={p}
                                className="rounded-[5px] bg-[#F3F8FF] px-2 py-0.5 text-xs text-black"
                              >
                                {PERMISSION_LABELS[p]}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {canManage && !isEditingThis && (
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => startForm(role.id)}
                            disabled={Boolean(reason)}
                            title={reason ?? undefined}
                            className="h-8 rounded-[5px] border border-main bg-white px-3 text-sm text-black hover:bg-[#F3F8FF] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Змінити
                          </button>
                          {isCustom && (
                            <button
                              type="button"
                              onClick={() => {
                                setNotice(null)
                                setDeleting(role)
                              }}
                              disabled={Boolean(reason)}
                              title={reason ?? undefined}
                              className="h-8 rounded-[5px] border border-[#E14848] bg-white px-3 text-sm text-[#E14848] hover:bg-[#E14848]/10 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Видалити
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {canManage && reason && !isOwnerRole(role) && (
                      <p className="text-xs text-[#5F6F82]">{reason}</p>
                    )}

                    {isEditingThis && (
                      <RoleForm
                        initial={role}
                        actorPermissions={actorPermissions}
                        submitLabel="Зберегти"
                        isPending={updateRole.isPending}
                        error={formError}
                        onCancel={closeForm}
                        onSubmit={(changes) => {
                          const lost =
                            role.id === membership?.role_id
                              ? lostPermissions(
                                  actorPermissions,
                                  changes.permissions,
                                )
                              : []
                          if (lost.length > 0) {
                            setSelfChange({ role, changes, lost })
                            return
                          }
                          saveRole(role.id, changes)
                        }}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}

        {roles && (
          <p className="text-xs text-[#8B99AA]">
            Власних ролей: {customCount} з {MAX_CUSTOM_ROLES}. Вбудовані ролі не
            видаляються; назву й права адміністратора й учасника можна змінити.
          </p>
        )}
      </section>

      {selfChange && (
        <ConfirmDialog
          title="Забрати права у власної ролі?"
          confirmLabel="Так, зберегти"
          pendingLabel="Збереження…"
          isPending={updateRole.isPending}
          onCancel={() => setSelfChange(null)}
          onConfirm={() => saveRole(selfChange.role.id, selfChange.changes)}
        >
          Це ваша роль: після збереження ви втратите права{' '}
          {formatPermissionList(selfChange.lost)}. Повернути їх зможе лише
          учасник із правом «Керувати ролями», зокрема власник організації.
        </ConfirmDialog>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Видалити роль «${deleting.name}»?`}
          confirmLabel="Видалити"
          pendingLabel="Видалення…"
          isPending={deleteRole.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            deleteRole.mutate(deleting.id, {
              onSuccess: () => {
                setNotice({
                  tone: 'success',
                  text: `Роль «${deleting.name}» видалено`,
                })
                setDeleting(null)
              },
              onError: (error) => {
                setNotice({
                  tone: 'error',
                  text: getApiErrorMessage(error, 'Не вдалося видалити роль'),
                })
                setDeleting(null)
              },
            })
          }
        >
          {deleting.members_count > 0
            ? `Учасники з цією роллю (${deleting.members_count}) отримають роль «Учасник» без прав і сповіщення про зміну.`
            : 'Цією роллю зараз ніхто не користується.'}
        </ConfirmDialog>
      )}
    </div>
  )
}

export default OrganizationRolesPage
