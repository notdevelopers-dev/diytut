import React, { useState } from 'react'
import { Download } from 'lucide-react'
import { RecentLoginsTable } from '../components/RecentLoginsTable'
import { useLoginStats } from '../hooks'
import { addDays, kyivHour, kyivToday } from '@/lib/kyiv-time'
import type { DailyLogins, HourlyLogins } from '../types'

type Period = 'today' | '7d' | '30d'

const PERIODS: { key: Period; label: string; days: number }[] = [
  { key: 'today', label: 'Сьогодні', days: 1 },
  { key: '7d', label: '7 днів', days: 7 },
  { key: '30d', label: '30 днів', days: 30 },
]

const WEEKDAYS = [
  'Неділя',
  'Понеділок',
  'Вівторок',
  'Середа',
  'Четвер',
  'П’ятниця',
  'Субота',
]

/**
 * Обраний період, що закінчується сьогодні, і такий самий період перед ним. Дні — за
 * Києвом, як рахує бекенд, а не за часовим поясом браузера адміністратора.
 */
const getPeriodRanges = (period: Period) => {
  const days = PERIODS.find((p) => p.key === period)?.days ?? 30
  const today = kyivToday()
  const from = addDays(today, -(days - 1))
  const prevTo = addDays(from, -1)
  const prevFrom = addDays(prevTo, -(days - 1))
  return {
    current: { from, to: today },
    previous: { from: prevFrom, to: prevTo },
  }
}

const getDelta = (current: number, previous: number | undefined) => {
  if (previous === undefined) return null
  if (previous === 0) {
    return current === 0
      ? { text: '0% до попереднього періоду', isUp: true }
      : { text: 'нова активність', isUp: true }
  }
  const pct = Math.round(((current - previous) / previous) * 100)
  return {
    text: `${pct > 0 ? '+' : ''}${pct}% до попереднього періоду`,
    isUp: pct >= 0,
  }
}

const getPeakDays = (days: DailyLogins[]) => {
  const totals: number[] = Array<number>(7).fill(0)
  days.forEach((d) => {
    totals[new Date(`${d.date}T00:00:00`).getDay()] += d.logins
  })
  const max = Math.max(...totals)
  if (max === 0) return null
  return totals
    .map((total, index) => ({ total, index }))
    .filter((x) => x.total === max)
    .map((x) => WEEKDAYS[x.index])
    .join(' та ')
}

/** 9 → «09:00–10:00» */
const hourRange = (hour: number) =>
  `${String(hour).padStart(2, '0')}:00–${String((hour + 1) % 24).padStart(2, '0')}:00`

/** Година(и) з найбільшою кількістю входів за день */
const getPeakHours = (hours: HourlyLogins[]) => {
  const max = Math.max(...hours.map((h) => h.logins))
  if (max === 0) return null
  return hours
    .filter((h) => h.logins === max)
    .map((h) => hourRange(h.hour))
    .join(', ')
}

/** Стовпчик графіка: по днях чи по годинах */
interface Bar {
  key: string
  title: string
  logins: number
}

interface StatCardProps {
  title: string
  value: string
  badge: { text: string; isUp: boolean } | null
}

const StatCard: React.FC<StatCardProps> = ({ title, value, badge }) => (
  <div className="rounded-lg border border-[#79B7FF] bg-white p-3">
    <div className="mb-2 text-sm font-bold">{title}</div>
    <div className="mb-2 rounded-md bg-[#DCECFF] py-3 text-center text-2xl font-bold">
      {value}
    </div>
    {badge && (
      <div
        className={`rounded-full px-3 py-1 text-center text-xs font-bold ${
          badge.isUp ? 'bg-[#B5F291]' : 'bg-[#E14848] text-white'
        }`}
      >
        {badge.text}
      </div>
    )}
  </div>
)

export const LoginStatsSection: React.FC = () => {
  const [period, setPeriod] = useState<Period>('30d')
  const ranges = getPeriodRanges(period)
  const currentQuery = useLoginStats(ranges.current.from, ranges.current.to)
  const previousQuery = useLoginStats(ranges.previous.from, ranges.previous.to)

  // Чекаємо обидва періоди, щоб порівняння не з'являлося окремо від цифр.
  // Без попереднього періоду просто не показуємо порівняння
  const isLoading = currentQuery.isPending || previousQuery.isPending
  const current = isLoading ? null : (currentQuery.data ?? null)
  const previous = isLoading ? null : (previousQuery.data ?? null)
  const hasError = !isLoading && current === null

  // За один день бекенд віддає й години (issue #76): один стовпчик на день нічого не показує
  const hours = current?.hours ?? null
  const bars: Bar[] = hours
    ? hours.map((h) => ({
        key: String(h.hour),
        title: `${hourRange(h.hour)}: входів ${h.logins}, унікальних ${h.unique_users}`,
        logins: h.logins,
      }))
    : (current?.days ?? []).map((d) => ({
        key: d.date,
        title: `${d.date}: входів ${d.logins}, унікальних ${d.unique_users}`,
        logins: d.logins,
      }))
  const maxLogins = Math.max(1, ...bars.map((bar) => bar.logins))
  // Сьогодні ще не скінчилося: входи порівнюємо з учорашніми до тієї самої години, а не
  // з цілим днем, інакше зранку завжди «спад». Унікальних по годинах не додати (той самий
  // користувач рахувався б у кожній годині), тож для них порівняння сьогодні немає
  const isToday = period === 'today'
  const previousLogins =
    isToday && previous?.hours
      ? previous.hours
          .filter((h) => h.hour <= kyivHour())
          .reduce((sum, h) => sum + h.logins, 0)
      : previous?.total_logins
  const peak = hours
    ? getPeakHours(hours)
    : current
      ? getPeakDays(current.days)
      : null

  const exportCsv = () => {
    if (!current) return
    const rows = hours
      ? [
          'date,hour,logins,unique_users',
          ...hours.map(
            (h) =>
              `${current.date_from},${h.hour},${h.logins},${h.unique_users}`,
          ),
        ]
      : [
          'date,logins,unique_users',
          ...current.days.map((d) => `${d.date},${d.logins},${d.unique_users}`),
        ]
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `login-stats_${current.date_from}_${current.date_to}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      {/* Заголовок і періоди */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="rounded-lg bg-[#F1D387] px-4 py-2 text-xl font-bold shadow-sm">
          Статистика
        </h1>
        {PERIODS.map((p) => (
          <button
            key={p.key}
            onClick={() => setPeriod(p.key)}
            className={`rounded-xl border border-[#79B7FF] px-4 py-2 text-sm font-bold transition ${
              period === p.key
                ? 'bg-[#79B7FF] shadow-md'
                : 'bg-[#DCECFF] hover:bg-[#79B7FF]/50'
            }`}
          >
            {p.label}
          </button>
        ))}
        <button
          onClick={exportCsv}
          disabled={!current}
          aria-label="Експортувати у CSV"
          className="flex h-10 w-12 items-center justify-center rounded-xl bg-[#79B7FF] shadow-md transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-[#C2D4EA]"
        >
          <Download className="h-5 w-5" />
        </button>
      </div>

      {isLoading && <p className="text-sm text-[#8B99AA]">Завантаження...</p>}
      {hasError && (
        <p className="text-sm font-bold text-[#E14848]">
          Не вдалося завантажити статистику
        </p>
      )}

      {current && (
        <>
          {/* Картки */}
          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
            <StatCard
              title="Загальна кількість входів"
              value={String(current.total_logins)}
              badge={getDelta(current.total_logins, previousLogins)}
            />
            <StatCard
              title="Унікальні користувачі"
              value={String(current.unique_users)}
              badge={
                isToday
                  ? null
                  : getDelta(current.unique_users, previous?.unique_users)
              }
            />
            <StatCard
              title={hours ? 'Пікова година' : 'Пікова активність'}
              value={peak ?? '—'}
              badge={null}
            />
          </div>

          {/* Графік по днях або, за один день, по годинах */}
          <div className="mb-6 rounded-lg border border-[#DCECFF] bg-white p-4">
            <div className="mb-3 text-sm font-bold">
              {hours
                ? `Входи по годинах (${current.date_from}, ${current.timezone})`
                : `Входи по днях (${current.date_from} — ${current.date_to})`}
            </div>
            <div className="flex h-28 items-end gap-1">
              {bars.map((bar) => (
                <div
                  key={bar.key}
                  title={bar.title}
                  className="flex-1 rounded-t bg-[#79B7FF]"
                  style={{
                    height: `${(bar.logins / maxLogins) * 100}%`,
                    minHeight: bar.logins > 0 ? '4px' : '2px',
                    opacity: bar.logins > 0 ? 1 : 0.25,
                  }}
                />
              ))}
            </div>
            {hours && (
              // Підписи кожні 6 годин під тими самими 24 колонками
              <div className="mt-1 flex gap-1 text-[10px] text-[#8B99AA]">
                {hours.map((h) => (
                  <span key={h.hour} className="flex-1 text-center">
                    {h.hour % 6 === 0 ? String(h.hour).padStart(2, '0') : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      <RecentLoginsTable />
    </div>
  )
}

export default LoginStatsSection
