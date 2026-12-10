import type { ReactNode } from 'react'
import { pageColumnsClass } from '@/components/ui'
import { fieldErrorId, fieldHintId } from './organizationFormStyles'

/**
 * Поля форми створення організації за макетом Figma (класи й id — в organizationFormStyles)
 */
export const FieldMessage = ({
  id,
  error,
  hint,
}: {
  id: string
  error?: string | null
  hint?: ReactNode
}) => (
  <>
    {error && (
      <p id={fieldErrorId(id)} className="text-xs text-danger-strong">
        {error}
      </p>
    )}
    {hint && (
      <p id={fieldHintId(id)} className="text-xs text-muted-strong">
        {hint}
      </p>
    )}
  </>
)

/**
 * Підпис, поле й текст під ним. `htmlFor` пов'язує підпис із полем; групі полів (список
 * посилань) підпис дає `<fieldset>` у місці виклику
 */
export const FormField = ({
  id,
  label,
  optional = false,
  error,
  hint,
  children,
}: {
  id: string
  label: string
  optional?: boolean
  error?: string | null
  hint?: ReactNode
  children: ReactNode
}) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <div className="flex items-baseline justify-between gap-3">
      <label htmlFor={id} className="text-sm font-semibold text-black">
        {label}
      </label>
      {optional && <OptionalMark />}
    </div>
    {children}
    <FieldMessage id={id} error={error} hint={hint} />
  </div>
)

export const OptionalMark = () => (
  <span className="text-xs text-muted-strong">Необов’язково</span>
)

/** Заготовка сторінки форми, поки вантажаться дані організації чи чернетки */
export const OrganizationFormSkeleton = () => (
  <div className={pageColumnsClass} aria-busy="true">
    <div className="flex h-[640px] animate-pulse flex-col gap-4 rounded-xl border border-main-light bg-white p-6">
      <div className="h-6 w-48 rounded bg-main-light" />
      <div className="h-11 rounded-lg bg-main-faint" />
      <div className="h-11 rounded-lg bg-main-faint" />
      <div className="h-11 rounded-lg bg-main-faint" />
    </div>
    <div className="h-48 animate-pulse rounded-xl border border-main-light bg-white" />
  </div>
)
