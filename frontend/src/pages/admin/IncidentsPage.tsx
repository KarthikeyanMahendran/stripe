import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertOctagon, ExternalLink, Plus, RefreshCw } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type {
  CustomerOut,
  IncidentOut,
  IncidentStatus,
  ServiceOut,
  SubscriptionOut,
} from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { formatDateTime, formatElapsedBetween } from '../../utils/format'

const INCIDENT_STATUSES: IncidentStatus[] = [
  'detected',
  'verifying',
  'confirmed',
  'resolved',
  'evaluated',
  'dismissed',
]

export function IncidentsPage() {
  const { isAdmin } = useAuth()
  const { pushToast } = useToast()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [incidents, setIncidents] = useState<IncidentOut[]>([])
  const [services, setServices] = useState<ServiceOut[]>([])
  const [customers, setCustomers] = useState<CustomerOut[]>([])
  const [subscriptions, setSubscriptions] = useState<SubscriptionOut[]>([])

  const [serviceFilter, setServiceFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | ''>('')

  // Report external outage modal
  const [reportOpen, setReportOpen] = useState(false)
  const [rServiceId, setRServiceId] = useState('')
  const [rComponentId, setRComponentId] = useState('')
  const [rStartedAt, setRStartedAt] = useState('')
  const [rEndedAt, setREndedAt] = useState('')
  const [rNote, setRNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const loadData = useCallback(async () => {
    setError(null)
    try {
      const [incList, svcList, custList, subList] = await Promise.all([
        api.listIncidents({
          serviceId: serviceFilter || undefined,
          status: statusFilter || undefined,
          limit: 100,
        }),
        api.listServices(),
        api.listCustomers(),
        api.listSubscriptions(),
      ])
      setIncidents(incList)
      setServices(svcList)
      setCustomers(custList)
      setSubscriptions(subList)
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [serviceFilter, statusFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleReportIncident = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      const created = await api.reportIncident({
        service_id: rServiceId,
        component_id: rComponentId || null,
        started_at: new Date(rStartedAt).toISOString(),
        ended_at: rEndedAt ? new Date(rEndedAt).toISOString() : null,
        note: rNote.trim(),
      })
      pushToast({
        variant: 'success',
        title: 'External incident recorded',
        description: `Status: ${created.status}`,
      })
      setReportOpen(false)
      setRNote('')
      setREndedAt('')
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not record incident', description: describeApiError(err) })
    } finally {
      setSubmitting(false)
    }
  }

  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id.slice(0, 8)
  const customerScopeFor = (inc: IncidentOut): string => {
    const affectedSubs = subscriptions.filter(
      (sub) =>
        sub.service_id === inc.service_id &&
        (inc.component_id === null || sub.component_id === null || sub.component_id === inc.component_id),
    )
    if (affectedSubs.length === 0) return 'No mapped subscriptions'
    const names = Array.from(
      new Set(
        affectedSubs.map(
          (sub) => customers.find((c) => c.id === sub.customer_id)?.name ?? sub.customer_id.slice(0, 8),
        ),
      ),
    )
    return names.length <= 2 ? names.join(', ') : `${names[0]} + ${names.length - 1} more`
  }

  const selectedService = services.find((s) => s.id === rServiceId)

  if (loading) return <LoadingState label="Loading incidents..." />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Incidents</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Outages verified from external probe worker evidence or trusted external status reports
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          {isAdmin ? (
            <button
              type="button"
              disabled={services.length === 0}
              onClick={() => {
                setRServiceId(services[0]?.id ?? '')
                setRComponentId('')
                setReportOpen(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" /> Log External Incident Report
            </button>
          ) : null}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData()} /> : null}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Service
          </label>
          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          >
            <option value="">All services</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Verification State
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as IncidentStatus | '')}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          >
            <option value="">All states</option>
            {INCIDENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {incidents.length === 0 ? (
        <EmptyState
          title="No incidents matching filter"
          description="When external health probes fail across consecutive checks, BreachBack detects and tracks incidents automatically."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Service</th>
                  <th className="px-4 py-3">Customer Scope</th>
                  <th className="px-4 py-3">Detected</th>
                  <th className="px-4 py-3">Recovered</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">State</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incidents.map((inc) => (
                  <tr key={inc.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5 font-semibold text-slate-900">
                      <Link
                        to={`/admin/incidents/${inc.id}`}
                        className="inline-flex items-center gap-1.5 hover:text-indigo-600"
                      >
                        <AlertOctagon className="h-3.5 w-3.5 text-slate-400" />
                        {serviceName(inc.service_id)}
                      </Link>
                      {inc.summary ? (
                        <p className="mt-0.5 max-w-xs truncate font-normal text-[11px] text-slate-500">
                          {inc.summary}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">{customerScopeFor(inc)}</td>
                    <td className="px-4 py-3.5 text-slate-600">{formatDateTime(inc.started_at)}</td>
                    <td className="px-4 py-3.5 text-slate-600">{formatDateTime(inc.ended_at)}</td>
                    <td className="px-4 py-3.5 tabular-nums font-medium text-slate-800">
                      {formatElapsedBetween(inc.started_at, inc.ended_at)}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={inc.status} />
                    </td>
                    <td className="px-4 py-3.5 capitalize text-slate-600">{inc.source}</td>
                    <td className="px-4 py-3.5 text-right">
                      <Link
                        to={`/admin/incidents/${inc.id}`}
                        className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-800"
                      >
                        Inspect <ExternalLink className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Report Incident Modal */}
      <Modal
        open={reportOpen}
        title="Log Trusted External Incident Report"
        subtitle="Record a verified outage from a provider status page or external notice (not a simulation)."
        onClose={() => setReportOpen(false)}
      >
        <form onSubmit={handleReportIncident} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Service *</label>
              <select
                required
                value={rServiceId}
                onChange={(e) => {
                  setRServiceId(e.target.value)
                  setRComponentId('')
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Component (optional)</label>
              <select
                value={rComponentId}
                onChange={(e) => setRComponentId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Whole service</option>
                {(selectedService?.components ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Started At *</label>
              <input
                type="datetime-local"
                required
                value={rStartedAt}
                onChange={(e) => setRStartedAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Ended At (optional if ongoing)</label>
              <input
                type="datetime-local"
                value={rEndedAt}
                onChange={(e) => setREndedAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Evidence / Source Note *</label>
            <textarea
              rows={3}
              required
              minLength={3}
              value={rNote}
              onChange={(e) => setRNote(e.target.value)}
              placeholder="External provider status page outage notice #..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReportOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Submit Report'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
