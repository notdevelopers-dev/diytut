import type { ReactNode } from 'react'

/** Плитка з числом у картці-підсумку: підпис зверху, значення великим. Лише всередині <dl> */
export const StatTile = ({
  label,
  value,
  hint,
}: {
  label: string
  value: ReactNode
  /** Дрібний підпис під значенням, напр. кількість відгуків */
  hint?: string
}) => (
  <div className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-main-faint px-3 py-2">
    <dt className="text-xs text-muted-strong">{label}</dt>
    <dd className="flex flex-col text-lg font-medium text-black">
      {value}
      {hint && (
        <span className="text-xs font-normal text-muted-strong">{hint}</span>
      )}
    </dd>
  </div>
)
