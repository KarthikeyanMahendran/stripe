import type { ReactNode } from 'react'

const TILE = {
  slate: 'bg-slate-100 text-slate-600',
  emerald: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700',
  rose: 'bg-rose-50 text-rose-700',
  indigo: 'bg-indigo-50 text-indigo-700',
  gold: 'bg-gold-50 text-gold-600',
} as const

export function MetricCard({
  title,
  value,
  subtitle,
  icon,
  accent = 'slate',
}: {
  title: string
  value: ReactNode
  subtitle?: string
  icon?: ReactNode
  accent?: keyof typeof TILE
}) {
  return (
    <div className="card flex items-start gap-3.5 p-4">
      {icon ? (
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${TILE[accent]}`}>{icon}</div>
      ) : null}
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p>
        <div className="mt-1 truncate text-xl font-semibold tracking-tight text-slate-900 tabular-nums">{value}</div>
        {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
      </div>
    </div>
  )
}
