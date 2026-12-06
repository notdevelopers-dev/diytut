import { useMemo } from 'react'
import avatarIcon from '@/assets/icons/menu/avatar.svg'
import { AVATAR_GRID, generateAvatar } from '@/lib/avatar'

const CELL = 10
// Відступ навколо візерунка, щоб він не торкався краю кола
const PADDING = 15
const VIEWBOX = AVATAR_GRID * CELL + PADDING * 2

/**
 * Аватар користувача, згенерований з його id (lib/avatar.ts): векторний, без запитів і файлів.
 * Поки id невідомий (дані ще вантажаться), показуємо іконку-заглушку з макета.
 * Аватар декоративний: ім'я користувача завжди поруч, тож читачам екрана він не потрібен.
 */
export const UserAvatar = ({
  userId,
  size,
  className = '',
}: {
  userId: number | string | null | undefined
  /** Розмір у пікселях; адаптивний розмір задає className (`size-11 sm:size-[54px]`) */
  size: number
  className?: string
}) => {
  const avatar = useMemo(
    () => (userId == null ? null : generateAvatar(userId)),
    [userId],
  )

  if (!avatar) {
    return (
      <img
        src={avatarIcon}
        alt=""
        width={size}
        height={size}
        className={`shrink-0 ${className}`}
      />
    )
  }

  return (
    <svg
      viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 rounded-full ${className}`}
    >
      <circle
        cx={VIEWBOX / 2}
        cy={VIEWBOX / 2}
        r={VIEWBOX / 2}
        fill={avatar.background}
      />
      {avatar.cells.map(([col, row]) => (
        <rect
          key={`${col}-${row}`}
          x={PADDING + col * CELL}
          y={PADDING + row * CELL}
          width={CELL}
          height={CELL}
          rx={2}
          fill={avatar.foreground}
        />
      ))}
    </svg>
  )
}
