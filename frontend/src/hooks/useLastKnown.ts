import { useState } from 'react'

/**
 * Значення, а поки воно невідоме (undefined) — останнє відоме в тій самій області `scope`
 * (проєкт, кабінет). Для лічильників на вкладках: вони не зникають, поки список іншої
 * вкладки чи пошуку вантажиться, і не переносяться з іншого проєкту чи кабінету.
 */
export const useLastKnown = <T>(
  value: T | undefined,
  scope: string | number,
): T | undefined => {
  const [known, setKnown] = useState<{ scope: string | number; value: T }>()
  if (
    value !== undefined &&
    (known?.scope !== scope || !Object.is(known.value, value))
  ) {
    // Оновлення стану під час рендеру: React одразу перерендерить без зайвого кадру
    setKnown({ scope, value })
  }
  if (value !== undefined) return value
  return known?.scope === scope ? known.value : undefined
}
