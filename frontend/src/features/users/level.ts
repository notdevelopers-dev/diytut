import type { ExperienceLevel } from '@/types/project'

/**
 * Межі рівнів досвіду в годинах (R-27, верхня межа включно), як у бекенді
 * (app/models/experience.py): 50 годин — ще «Новачок», 50,01 — уже «Зацікавлений».
 * У «Профі» верхньої межі немає.
 */
export const LEVEL_STEPS: readonly {
  level: ExperienceLevel
  from: number
  to: number | null
}[] = [
  { level: 'novice', from: 0, to: 50 },
  { level: 'interested', from: 50, to: 150 },
  { level: 'amateur', from: 150, to: 300 },
  { level: 'experienced', from: 300, to: 500 },
  { level: 'pro', from: 500, to: null },
]

/** Порядковий номер рівня: 1 — «Новачок», 5 — «Профі» */
export const levelNumber = (level: ExperienceLevel) =>
  LEVEL_STEPS.findIndex((step) => step.level === level) + 1

/** Частка шляху від нижньої межі рівня до верхньої, 0–100; на «Профі» — 100 */
export const levelProgress = (level: ExperienceLevel, hours: number) => {
  const step = LEVEL_STEPS.find((s) => s.level === level)
  if (!step || step.to === null) return 100
  const share = ((hours - step.from) / (step.to - step.from)) * 100
  return Math.min(100, Math.max(0, share))
}

/** "52.50" → «52,5 год» */
export const formatHoursValue = (hours: string | number) =>
  `${Number(hours).toLocaleString('uk-UA', { maximumFractionDigits: 2 })} год`
