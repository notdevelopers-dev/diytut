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
  <div className="flex min-w-0 flex-col gap-0.5 rounded-lg bg-[#F7FBFF] px-3 py-2">
    <dt className="text-xs text-[#5F6F82]">{label}</dt>
    <dd className="flex flex-col text-lg font-bold text-black">
      {value}
      {hint && (
        <span className="text-xs font-normal text-[#5F6F82]">{hint}</span>
      )}
    </dd>
  </div>
)
