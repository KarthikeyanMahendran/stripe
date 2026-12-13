import { useCallback } from 'react'
import { BellRing, CheckCircle2 } from 'lucide-react'
import { api } from '../../api/endpoints'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatDateTime } from '../../utils/format'

export function PortalAlertsPage() {
  const fetcher = useCallback(() => api.portalAlerts(), [])
  const { data, loading, error, refresh } = useApiQuery(fetcher)
  if (loading) return <LoadingState label="Loading alerts..." />
  const alerts = data ?? []
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Alerts from your provider</h1>
        <p className="mt-0.5 text-xs text-slate-500">Sent when an outage is confirmed and again when service is restored.</p>
      </div>
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}
      {alerts.length === 0 ? (
        <EmptyState title="No alerts" description="You will see a message here whenever a service you use is disrupted." />
      ) : (
        <ol className="relative space-y-4 border-l border-slate-200 pl-6">
          {alerts.map((a) => {
            const restored = a.kind === 'incident_resolved'
            return (
              <li key={a.id} className="card relative p-4">
                <span className={`absolute top-4 -left-[35px] flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-slate-50 ${restored ? 'bg-emerald-500' : 'bg-rose-500'} text-white`}>
                  {restored ? <CheckCircle2 className="h-3.5 w-3.5" /> : <BellRing className="h-3.5 w-3.5" />}
                </span>
                <p className="text-xs font-semibold text-slate-900">{restored ? 'Service restored' : 'Disruption confirmed'}</p>
                <p className="mt-1 text-sm text-slate-700">{a.message}</p>
                <p className="mt-2 text-[11px] text-slate-400">{formatDateTime(a.created_at)}</p>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
