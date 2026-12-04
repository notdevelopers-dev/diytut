import { Fragment } from 'react'
import { openNotificationCabinet } from '../hooks'
import type { UnreadElsewhere } from '../utils'

/**
 * «Ще 2 непрочитані у профілі волонтера і 1 непрочитане в «Фонд Добро»»: кожна частина —
 * кнопка, що перемикає режим чи активну організацію, і список одразу показує той кабінет.
 */
export const UnreadElsewhereLinks = ({
  items,
  className,
}: {
  items: UnreadElsewhere[]
  className?: string
}) => {
  if (items.length === 0) return null
  return (
    <p className={className}>
      Ще{' '}
      {items.map((item, index) => (
        <Fragment key={item.organizationId ?? 'personal'}>
          {index > 0 && ' і '}
          <button
            type="button"
            onClick={() => openNotificationCabinet(item.organizationId)}
            className="cursor-pointer font-medium text-main underline hover:text-main-hover"
          >
            {item.label}
          </button>
        </Fragment>
      ))}
    </p>
  )
}
