import type { ReactNode } from 'react'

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
  accent?: 'slate' | 'emerald' | 'amber' | 'rose' | 'indigo'
}) {
  const accentRing =
    accent === 'emerald'
      ? 'border-l-4 border-l-emerald-500'
      : accent === 'amber'
        ? 'border-l-4 border-l-amber-500'
        : accent === 'rose'
          ? 'border-l-4 border-l-rose-500'
          : accent === 'indigo'
            ? 'border-l-4 border-l-indigo-500'
            : ''

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white p-4 shadow-xs ${accentRing}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</span>
        {icon ? <span className="text-slate-400">{icon}</span> : null}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
        {value}
      </div>
      {subtitle ? <p className="mt-1 text-xs text-slate-500">{subtitle}</p> : null}
    </div>
  )
}
