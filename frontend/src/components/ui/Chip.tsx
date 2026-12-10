import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { type ChipTone, chipClass } from './cardStyles.ts'

/** «Пігулка» зі значенням: години, стан, сфера. Колір задає лише tone */
export const Chip = ({
  tone = 'plain',
  icon: Icon,
  children,
  className = '',
  testId,
}: {
  tone?: ChipTone
  icon?: LucideIcon
  children: ReactNode
  className?: string
  testId?: string
}) => (
  <span data-testid={testId} className={`${chipClass(tone)} ${className}`}>
    {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
    {children}
  </span>
)
