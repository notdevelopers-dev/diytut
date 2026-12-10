import { useId } from 'react'
import { OrganizationAvatar } from '@/components/ui'
import { FieldMessage } from '@/features/organizations/components/OrganizationFormControls'
import { fieldDescribedBy } from '@/features/organizations/components/organizationFormStyles'
import { ORG_AVATARS, ORG_AVATAR_LABELS } from '@/types/organization'
import type { OrgAvatar } from '@/types/organization'

const HINT = 'Показується в кабінеті, меню й на сторінці організації.'

/**
 * Вибір аватарки організації з базових іконок. Радіокнопки, тож стрілки на клавіатурі
 * перемикають іконку, а читач екрана називає її («Серце», «Лапа»…). `id` отримує обрана
 * радіокнопка: на неї переходить фокус, якщо бекенд відхилив значення
 */
export const OrgAvatarPicker = ({
  id,
  value,
  onChange,
  error,
}: {
  id: string
  value: OrgAvatar
  onChange: (avatar: OrgAvatar) => void
  error?: string | null
}) => {
  const name = useId()

  return (
    <fieldset
      className="flex min-w-0 flex-col gap-1.5"
      aria-describedby={fieldDescribedBy(id, { error, hint: HINT })}
    >
      <legend className="mb-1.5 text-sm font-semibold text-black">
        Аватарка
      </legend>
      <div className="flex flex-wrap gap-2">
        {ORG_AVATARS.map((avatar) => (
          <label
            key={avatar}
            title={ORG_AVATAR_LABELS[avatar]}
            className="cursor-pointer rounded-full"
          >
            <input
              id={avatar === value ? id : undefined}
              type="radio"
              name={name}
              value={avatar}
              checked={avatar === value}
              onChange={() => onChange(avatar)}
              aria-invalid={Boolean(error) || undefined}
              className="peer sr-only"
            />
            <span className="sr-only">{ORG_AVATAR_LABELS[avatar]}</span>
            {/* Обрана — з темною обвідкою, решта приглушені, щоб вибір було видно одразу; під
                курсором світлішають лише ті, що можна обрати.
                Фокус клавіатури — окремою зовнішньою рамкою, щоб не ховати обвідку вибору */}
            <OrganizationAvatar
              avatar={avatar}
              size={44}
              className="opacity-55 ring-offset-2 transition-opacity peer-checked:opacity-100 peer-checked:ring-2 peer-checked:ring-black peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-main peer-enabled:peer-not-checked:hover:opacity-90"
            />
          </label>
        ))}
      </div>
      <FieldMessage id={id} error={error} hint={HINT} />
    </fieldset>
  )
}
