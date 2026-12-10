import { useId } from 'react'
import { OrganizationAvatar } from '@/components/ui'
import { ORG_AVATARS, ORG_AVATAR_LABELS } from '@/types/organization'
import type { OrgAvatar } from '@/types/organization'

/**
 * Вибір аватарки організації з базових іконок. Радіокнопки, тож стрілки на клавіатурі
 * перемикають іконку, а читач екрана називає її («Серце», «Лапа»…).
 */
export const OrgAvatarPicker = ({
  value,
  onChange,
  disabled = false,
}: {
  value: OrgAvatar
  onChange: (avatar: OrgAvatar) => void
  disabled?: boolean
}) => {
  const name = useId()

  return (
    <fieldset className="flex flex-col gap-1" disabled={disabled}>
      <legend className="mb-1 text-xs font-medium text-black">Аватарка</legend>
      <div className="flex flex-wrap gap-2">
        {ORG_AVATARS.map((avatar) => (
          <label
            key={avatar}
            title={ORG_AVATAR_LABELS[avatar]}
            className="cursor-pointer rounded-full has-disabled:cursor-not-allowed"
          >
            <input
              type="radio"
              name={name}
              value={avatar}
              checked={value === avatar}
              onChange={() => onChange(avatar)}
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
      <span className="text-[10px] text-gray-500">
        Показується в кабінеті, меню й на сторінці організації
      </span>
    </fieldset>
  )
}
