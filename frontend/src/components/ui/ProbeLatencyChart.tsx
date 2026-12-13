import type { ProbeOut } from '../../api/types'
import { formatDateTime } from '../../utils/format'

export function ProbeLatencyChart({ probes }: { probes: ProbeOut[] }) {
  if (probes.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
        No probe results recorded yet for this service.
      </div>
    )
  }

  // Backend returns newest first; render oldest -> newest left-to-right
  const ordered = [...probes].slice(0, 30).reverse()
  const maxLatency = Math.max(
    100,
    ...ordered.map((p) => (typeof p.latency_ms === 'number' ? p.latency_ms : 0)),
  )

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>Recent {ordered.length} probe checks (oldest → newest)</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-emerald-500" /> Success
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-rose-500" /> Failure
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-amber-400" /> Monitor error
          </span>
        </div>
      </div>

      <div className="flex h-28 items-end gap-1 rounded-lg border border-slate-200 bg-slate-50 p-3">
        {ordered.map((p) => {
          const latency = typeof p.latency_ms === 'number' ? p.latency_ms : 0
          const heightPct = p.outcome === 'success' ? Math.max(18, Math.round((latency / maxLatency) * 100)) : 100
          const color =
            p.outcome === 'success'
              ? 'bg-emerald-500 hover:bg-emerald-600'
              : p.outcome === 'failure'
                ? 'bg-rose-500 hover:bg-rose-600'
                : 'bg-amber-400 hover:bg-amber-500'

          return (
            <div
              key={p.id}
              title={`${formatDateTime(p.probed_at)} • ${p.outcome} • status ${p.status_code ?? '—'} • ${p.latency_ms ?? '—'} ms`}
              className="group relative flex h-full flex-1 items-end"
            >
              <div
                style={{ height: `${heightPct}%` }}
                className={`w-full rounded-t transition-all ${color}`}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
