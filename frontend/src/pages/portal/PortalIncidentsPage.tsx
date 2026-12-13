import { useCallback } from 'react'
import { RefreshCw } from 'lucide-react'
import { api } from '../../api/endpoints'
import { ProgressPipeline } from '../../components/ui/ProgressPipeline'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatDateTime, formatElapsedBetween, mapIncidentStatusForCustomer } from '../../utils/format'

const CUSTOMER_STAGES = ['detected', 'under review', 'approved', 'applied']

export function PortalIncidentsPage() {
  const fetcher = useCallback(async () => {
    const [incidents, services] = await Promise.all([api.portalIncidents(), api.portalStatus()])
    return { incidents, services }
  }, [])

  const { data, loading, error, refresh } = useApiQuery(fetcher)
  const incidents = data?.incidents ?? []
  const services = data?.services ?? []

  const serviceName = (id: string) => services.find((s) => s.service_id === id)?.name ?? id.slice(0, 8)

  if (loading) return <LoadingState label="Loading incident history..." />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Incident History</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Confirmed and resolved service disruptions affecting your subscribed services
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Compensation progression stages
        </p>
        <ProgressPipeline stages={CUSTOMER_STAGES} current="detected" />
      </div>

      {incidents.length === 0 ? (
        <EmptyState
          title="No confirmed incidents"
          description="No verified outages have impacted your services."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Service</th>
                  <th className="px-4 py-3">Started</th>
                  <th className="px-4 py-3">Recovered</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incidents.map((inc) => {
                  const mapped = mapIncidentStatusForCustomer(inc.status)
                  return (
                    <tr key={inc.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5 font-semibold text-slate-900">{serviceName(inc.service_id)}</td>
                      <td className="px-4 py-3.5 text-slate-600">{formatDateTime(inc.started_at)}</td>
                      <td className="px-4 py-3.5 text-slate-600">{formatDateTime(inc.ended_at)}</td>
                      <td className="px-4 py-3.5 tabular-nums font-medium text-slate-800">
                        {formatElapsedBetween(inc.started_at, inc.ended_at)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={mapped.stage} label={mapped.label} />
                      </td>
                      <td className="max-w-sm px-4 py-3.5 text-slate-600">{inc.summary || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
