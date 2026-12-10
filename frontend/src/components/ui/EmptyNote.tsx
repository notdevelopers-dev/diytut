import type { ReactNode } from 'react'

/**
 * Порожній стан усередині картки: лише текст по центру, без власної рамки, щоб не було
 * «коробки в коробці». Для окремого стану на всю сторінку обгорніть у cardClass
 */
export const EmptyNote = ({
  title,
  text,
  children,
}: {
  title: string
  text: string
  /** Дія під текстом: посилання чи кнопка */
  children?: ReactNode
}) => (
  <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
    <h3 className="text-base font-medium text-black">{title}</h3>
    <p className="max-w-md text-sm text-muted-strong">{text}</p>
    {children}
  </div>
)
