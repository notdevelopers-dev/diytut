import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { RetryNotice } from '@/components/feedback'
import {
  actionButtonClass,
  Breadcrumbs,
  cardClass,
  cardTitleClass,
  chipClass,
  ConfirmDialog,
  pageColumnsClass,
  pageContainerClass,
  PageHeader,
  pageHeaderMutedClass,
  StatTile,
} from '@/components/ui'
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

const quietButtonClass =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap text-muted-strong transition hover:bg-main-faint hover:text-black disabled:cursor-not-allowed disabled:opacity-50'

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

  const nameId = initial ? `role-${initial.id}-name` : 'role-new-name'
  return (
    <form
      aria-label={initial ? `Зміна ролі ${initial.name}` : 'Нова роль'}
      className="flex flex-col gap-4"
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
      <div className="flex flex-col gap-1.5">
        <label htmlFor={nameId} className="text-sm font-medium text-black">
          Назва ролі
        </label>
        <input
          id={nameId}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            // Помилка зникає, щойно назву почали вводити
            if (nameError && e.target.value.trim()) setNameError(null)
          }}
          maxLength={MAX_ROLE_NAME_LENGTH}
          disabled={isPending}
          aria-invalid={Boolean(nameError)}
          aria-describedby={nameError ? `${nameId}-error` : undefined}
          placeholder="Напр., Координатор"
          className={`h-11 w-full max-w-md rounded-[7px] border bg-main-light px-4 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none ${
            nameError ? 'border-red-500' : 'border-main'
          }`}
        />
        {nameError && (
          <span
            id={`${nameId}-error`}
            role="alert"
            className="text-xs font-medium text-danger-strong"
          >
            {nameError}
          </span>
        )}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-black">
          Права{' '}
          <span className="font-normal text-muted-strong">
            · вибрано {permissions.length} з {ORG_PERMISSIONS.length}
          </span>
        </legend>
        <div className="grid gap-2 md:grid-cols-2">
          {ORG_PERMISSIONS.map((permission) => {
            const isHeld = actorPermissions.includes(permission.key)
            const isChecked = permissions.includes(permission.key)
            // Право, якого немає в самого, не видати (бекенд відповість 403). Ролі з такими
            // правами сюди не потрапляють: їх змінювати не можна взагалі
            const isDisabled = isPending || !isHeld
            return (
              <label
                key={permission.key}
                className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                  isChecked
                    ? 'border-main bg-main-faint'
                    : 'border-main-light bg-white'
                } ${
                  isDisabled
                    ? 'cursor-not-allowed opacity-60'
                    : 'cursor-pointer hover:border-main'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  disabled={isDisabled}
                  onChange={() => toggle(permission.key)}
                  className="mt-0.5 size-4 shrink-0 accent-main"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium text-black">
                    {permission.label}
                  </span>
                  <span className="text-xs text-muted-strong">
                    {permission.description}
                    {!isHeld && ' · цього права немає у вас'}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-sm font-medium text-danger-strong">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-main-light pt-4">
        <button
          type="button"
          onClick={onCancel}
          disabled={isPending}
          className="h-10 cursor-pointer rounded-full px-5 text-sm text-muted-strong transition hover:bg-main-faint hover:text-black disabled:cursor-not-allowed disabled:opacity-50"
        >
          Скасувати
        </button>
        <button
          type="submit"
          disabled={isPending}
          className={actionButtonClass.primary}
        >
          {isPending ? 'Збереження…' : submitLabel}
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

  const createButton = canManage && !isCreating && (
    <button
      type="button"
      onClick={() => startForm(null)}
      disabled={!canCreateMore}
      aria-describedby={canCreateMore ? undefined : 'roles-limit-note'}
      className={`${actionButtonClass.primary} w-fit`}
    >
      <Plus aria-hidden="true" className="size-4" />
      Створити роль
    </button>
  )

  return (
    <div className="flex flex-col">
      <PageHeader>
        <Breadcrumbs
          items={[
            {
              label: 'Учасники організації',
              to: '/organization/dashboard?tab=members',
            },
            { label: 'Ролі й права' },
          ]}
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="font-head text-3xl text-black sm:text-4xl">
              Ролі й права
            </h1>
            <p className={`text-sm ${pageHeaderMutedClass}`}>
              {membership?.name ?? 'Організація'}
              {roles &&
                ` · ${roles.length} ${pluralUk(roles.length, 'роль', 'ролі', 'ролей')}`}
            </p>
          </div>
          {createButton}
        </div>
      </PageHeader>

      <div className={`${pageContainerClass} flex flex-col gap-5 py-5`}>
        {!canManage && (
          <p className="rounded-xl border border-info bg-info-light px-4 py-3 text-sm text-black">
            {isBlocked
              ? 'Організацію заблоковано: змінювати ролі не можна.'
              : 'Ролі бачить кожен учасник. Створювати, змінювати й призначати їх можуть учасники з правом «Керувати ролями».'}
          </p>
        )}

        {notice && (
          <p
            role={notice.tone === 'error' ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-sm text-black ${
              notice.tone === 'success' ? 'bg-success/60' : 'bg-danger/15'
            }`}
          >
            {notice.text}
          </p>
        )}

        <div className={pageColumnsClass}>
          <section
            aria-label="Ролі організації"
            className="flex min-w-0 flex-col gap-4"
          >
            {isCreating && (
              <div className={`${cardClass} border-main`}>
                <h2 className={cardTitleClass}>Нова роль</h2>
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
              </div>
            )}

            {isLoading ? (
              <p className="py-8 text-center text-sm text-muted-strong">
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
                <ul className="flex flex-col gap-4">
                  {roles.map((role) => {
                    const reason = lockReason(role)
                    const isEditingThis = editingId === role.id
                    const isCustom = role.system_key === null
                    const reasonId = `role-${role.id}-lock`
                    return (
                      <li
                        key={role.id}
                        data-testid="role-card"
                        className={`${cardClass} ${isEditingThis ? 'border-main' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2
                                className={`inline-flex h-8 max-w-full items-center truncate rounded-full px-4 text-base font-medium text-black ${roleTone(role)}`}
                              >
                                {role.name}
                              </h2>
                              {!isCustom && (
                                <span className={chipClass('muted')}>
                                  Вбудована
                                </span>
                              )}
                            </div>
                            <span className="text-sm text-muted-strong">
                              {role.members_count}{' '}
                              {pluralUk(
                                role.members_count,
                                'учасник',
                                'учасники',
                                'учасників',
                              )}
                            </span>
                          </div>

                          {/* Роль власника не змінюється: кнопок для неї немає */}
                          {canManage &&
                            !isEditingThis &&
                            !isOwnerRole(role) && (
                              <div className="flex shrink-0 flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => startForm(role.id)}
                                  disabled={Boolean(reason)}
                                  aria-label={`Змінити роль ${role.name}`}
                                  aria-describedby={
                                    reason ? reasonId : undefined
                                  }
                                  className={quietButtonClass}
                                >
                                  <Pencil
                                    aria-hidden="true"
                                    className="size-4"
                                  />
                                  <span className="hidden sm:inline">
                                    Змінити
                                  </span>
                                </button>
                                {isCustom && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNotice(null)
                                      setDeleting(role)
                                    }}
                                    disabled={Boolean(reason)}
                                    aria-label={`Видалити роль ${role.name}`}
                                    aria-describedby={
                                      reason ? reasonId : undefined
                                    }
                                    className={`${quietButtonClass} hover:bg-danger-bg hover:text-danger-strong`}
                                  >
                                    <Trash2
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                    <span className="hidden sm:inline">
                                      Видалити
                                    </span>
                                  </button>
                                )}
                              </div>
                            )}
                        </div>

                        {isEditingThis ? (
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
                        ) : isOwnerRole(role) ? (
                          <p className="text-sm text-black">
                            Усі права, зокрема й ті, що з’являться згодом.
                          </p>
                        ) : role.permissions.length === 0 ? (
                          <p className="text-sm text-muted-strong">
                            Без прав: бачить організацію й ролі, але нічого не
                            змінює.
                          </p>
                        ) : (
                          <ul
                            aria-label={`Права ролі ${role.name}`}
                            className="flex flex-wrap gap-1.5"
                          >
                            {role.permissions.map((p) => (
                              <li key={p} className={chipClass('info')}>
                                <Check
                                  aria-hidden="true"
                                  className="mr-1 size-3.5"
                                />
                                {PERMISSION_LABELS[p]}
                              </li>
                            ))}
                          </ul>
                        )}

                        {canManage &&
                          reason &&
                          !isOwnerRole(role) &&
                          !isEditingThis && (
                            <p
                              id={reasonId}
                              className="text-xs text-muted-strong"
                            >
                              {reason}
                            </p>
                          )}
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </section>

          <aside
            aria-labelledby="roles-about-title"
            className={`${cardClass} lg:sticky lg:top-4`}
          >
            <h2 id="roles-about-title" className={cardTitleClass}>
              Як працюють ролі
            </h2>
            {roles && (
              <dl className="grid grid-cols-2 gap-2">
                <StatTile
                  label="Власних ролей"
                  value={`${customCount} з ${MAX_CUSTOM_ROLES}`}
                />
                <StatTile
                  label="Учасників"
                  value={roles.reduce((sum, r) => sum + r.members_count, 0)}
                />
              </dl>
            )}
            {!canCreateMore && (
              <p id="roles-limit-note" className="text-sm text-danger-strong">
                Більше власних ролей створити не можна: видаліть непотрібну.
              </p>
            )}
            <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-black marker:text-main">
              <li>
                Вбудовані ролі не видаляються. Назву й права адміністратора й
                учасника можна змінити, роль власника — ні.
              </li>
              <li>Видати можна лише ті права, які є у вас самих.</li>
              <li>
                Якщо видалити роль, її учасники отримають роль «Учасник» і
                сповіщення про зміну.
              </li>
              <li>
                Ролі учасникам призначають на вкладці{' '}
                <Link
                  to="/organization/dashboard?tab=members"
                  className="text-black underline underline-offset-2 hover:no-underline"
                >
                  «Учасники»
                </Link>
                .
              </li>
            </ul>
          </aside>
        </div>
      </div>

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
