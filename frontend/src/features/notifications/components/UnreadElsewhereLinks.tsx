import { Fragment } from 'react'
import { useOpenNotificationCabinet } from '../hooks'
import { listSeparator } from '../utils'
import type { UnreadElsewhere } from '../utils'

/**
 * «Ще 2 непрочитані у профілі волонтера, 1 непрочитане в «А» і 3 непрочитані в «Б»»: кожна
 * частина — кнопка, що перемикає режим чи активну організацію (і відкриває профіль, як
 * перемикач у меню); список сповіщень одразу показує той кабінет.
 */
export const UnreadElsewhereLinks = ({
  items,
  className,
}: {
  items: UnreadElsewhere[]
  className?: string
}) => {
  const openCabinet = useOpenNotificationCabinet()
  if (items.length === 0) return null
  return (
    <p className={className}>
      Ще{' '}
      {items.map((item, index) => (
        <Fragment key={item.organizationId ?? 'personal'}>
          {listSeparator(index, items.length)}
          <button
            type="button"
            onClick={() => openCabinet(item.organizationId)}
            className="cursor-pointer font-medium text-black underline underline-offset-2 hover:text-main"
          >
            {item.label}
          </button>
        </Fragment>
      ))}
    </p>
  )
}
