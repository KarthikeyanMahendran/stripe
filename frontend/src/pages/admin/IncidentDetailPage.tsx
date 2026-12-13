import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Clock, RefreshCw, ShieldCheck, Users, XCircle } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type {
  IncidentDetail,
  MaintenanceOut,
  RuleOut,
  ServiceHealthOut,
  ServiceOut,
} from '../../api/types'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { ProgressPipeline } from '../../components/ui/ProgressPipeline'
import { ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { formatDateTime, formatElapsedBetween } from '../../utils/format'

const INCIDENT_PIPELINE = ['detected', 'verifying', 'confirmed', 'resolved', 'evaluated']

export function IncidentDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { isAdmin } = useAuth()
  const { pushToast } = useToast()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [incident, setIncident] = useState<IncidentDetail | null>(null)
  const [service, setService] = useState<ServiceOut | null>(null)
  const [health, setHealth] = useState<ServiceHealthOut | null>(null)
  const [maintenance, setMaintenance] = useState<MaintenanceOut[]>([])
  const [rules, setRules] = useState<RuleOut[]>([])

  const [actionDialog, setActionDialog] = useState<'confirm' | 'dismiss' | 'resolve' | null>(null)
  const [busy, setBusy] = useState(false)

  const loadData = useCallback(async () => {
    if (!id) return
    setError(null)
    try {
      const inc = await api.getIncident(id)
      const [svc, h, maint, ruleList] = await Promise.all([
        api.getService(inc.service_id),
        api.getServiceHealth(inc.service_id),
        api.listMaintenance(inc.service_id),
        api.listSlaRules(inc.service_id),
      ])
      setIncident(inc)
      setService(svc)
      setHealth(h)
      setMaintenance(maint)
      setRules(ruleList)
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleAction = async (note: string) => {
    if (!incident || !actionDialog) return
    setBusy(true)
    try {
      if (actionDialog === 'confirm' || actionDialog === 'dismiss') {
        await api.verifyIncident(incident.id, actionDialog, note)
      } else {
        await api.resolveIncident(incident.id, { note })
      }
      pushToast({ variant: 'success', title: `Incident updated (${actionDialog})` })
      setActionDialog(null)
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Action failed', description: describeApiError(err) })
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <LoadingState label="Loading incident evidence..." />
  if (!incident && error) return <ErrorBanner message={error} onRetry={() => void loadData()} />
  if (!incident) return null

  const canVerify = isAdmin && (incident.status === 'detected' || incident.status === 'verifying')
  const canResolve = isAdmin && incident.status === 'confirmed'
  const component = service?.components.find((c) => c.id === incident.component_id)

  const activeRuleVersions = rules
    .map((r) => ({
      rule: r,
      approved: [...r.versions].reverse().find((v) => v.status === 'approved'),
    }))
    .filter((x) => Boolean(x.approved))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to="/admin/incidents"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Incidents
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              {service?.name ?? 'Service'} Incident
            </h1>
            <StatusBadge status={incident.status} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            ID: <span className="font-mono">{incident.id}</span> • Source: {incident.source}
            {component ? ` • Component: ${component.name}` : ' • Scope: Whole service'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/admin/incidents/${incident.id}/impact`} className="btn-gold">
            <Users className="h-3.5 w-3.5" /> Impact & goodwill
          </Link>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>

          {canVerify ? (
            <>
              <button
                type="button"
                onClick={() => setActionDialog('dismiss')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <XCircle className="h-3.5 w-3.5" /> Dismiss
              </button>
              <button
                type="button"
                onClick={() => setActionDialog('confirm')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Outage
              </button>
            </>
          ) : null}

          {canResolve ? (
            <button
              type="button"
              onClick={() => setActionDialog('resolve')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Mark Resolved & Evaluate
            </button>
          ) : null}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData()} /> : null}

      {/* Lifecycle Progression */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Verification Lifecycle</h2>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Clock className="h-3.5 w-3.5" />
            Duration: {formatElapsedBetween(incident.started_at, incident.ended_at)}
          </span>
        </div>

        <ProgressPipeline
          stages={INCIDENT_PIPELINE}
          current={incident.status}
          terminalNegative="dismissed"
        />

        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-xs sm:grid-cols-3">
          <div>
            <span className="block text-[11px] font-medium text-slate-500">Detected / Started At</span>
            <span className="font-semibold text-slate-900">{formatDateTime(incident.started_at)}</span>
          </div>
          <div>
            <span className="block text-[11px] font-medium text-slate-500">Recovered / Ended At</span>
            <span className="font-semibold text-slate-900">{formatDateTime(incident.ended_at)}</span>
          </div>
          <div>
            <span className="block text-[11px] font-medium text-slate-500">Summary</span>
            <span className="text-slate-800">{incident.summary || '—'}</span>
          </div>
        </div>
      </section>

      {/* Timeline & Probe Evidence */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-sm font-semibold text-slate-900">State Transition Timeline</h2>
          <p className="mt-0.5 text-xs text-slate-500">Audit-backed transition events and probe evidence</p>

          <ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-4">
            {incident.events.map((ev, idx) => (
              <li key={idx} className="relative">
                <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-indigo-600" />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    {ev.from_status ? `${ev.from_status} → ` : ''}
                    {ev.to_status}
                  </span>
                  <span className="text-[11px] text-slate-500">{formatDateTime(ev.created_at)}</span>
                </div>
                {ev.note ? <p className="mt-1 text-xs text-slate-600">{ev.note}</p> : null}
                {Object.keys(ev.evidence).length > 0 ? (
                  <pre className="mt-1.5 overflow-x-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-100">
                    {JSON.stringify(ev.evidence, null, 2)}
                  </pre>
                ) : null}
              </li>
            ))}
          </ol>
        </section>

        {/* Exclusions & SLA Rules */}
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Applicable Approved SLA Rules</h2>
            {activeRuleVersions.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No approved SLA rules configured for this service.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {activeRuleVersions.map(({ rule, approved }) =>
                  approved ? (
                    <div key={rule.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">
                          {rule.name} (v{approved.version})
                        </span>
                        <StatusBadge status={approved.status} />
                      </div>
                      <p className="mt-1 text-slate-600">
                        Effective {approved.effective_from} • TZ: {approved.terms.timezone} • Min duration:{' '}
                        {approved.terms.min_duration_seconds ?? 0}s • Grace: {approved.terms.grace_seconds ?? 0}s
                      </p>
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Maintenance Exclusions Context</h2>
            {maintenance.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No maintenance windows recorded on this service.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {maintenance.map((m) => (
                  <div key={m.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <p className="font-semibold text-slate-800">
                      {formatDateTime(m.starts_at)} → {formatDateTime(m.ends_at)}
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      Announced: {formatDateTime(m.announced_at)} • {m.description || 'No description'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Probe History Snapshot */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-900">Recent Service Probe Evidence</h2>
        <p className="mt-0.5 text-xs text-slate-500">Latest worker probe outcomes for {service?.name}</p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Outcome</th>
                <th className="px-4 py-2.5">Status Code</th>
                <th className="px-4 py-2.5">Latency</th>
                <th className="px-4 py-2.5">Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(health?.recent_probes ?? []).slice(0, 15).map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2 text-slate-600">{formatDateTime(p.probed_at)}</td>
                  <td className="px-4 py-2">
                    <StatusBadge status={p.outcome} />
                  </td>
                  <td className="px-4 py-2 font-mono text-slate-700">{p.status_code ?? '—'}</td>
                  <td className="px-4 py-2 tabular-nums text-slate-700">
                    {p.latency_ms !== null ? `${p.latency_ms} ms` : '—'}
                  </td>
                  <td className="max-w-sm truncate px-4 py-2 font-mono text-[11px] text-slate-500">
                    {Object.keys(p.evidence).length > 0 ? JSON.stringify(p.evidence) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(actionDialog)}
        title={
          actionDialog === 'confirm'
            ? 'Confirm Incident'
            : actionDialog === 'dismiss'
              ? 'Dismiss Incident as False Positive'
              : 'Resolve Incident & Trigger SLA Evaluation'
        }
        description={
          actionDialog === 'confirm'
            ? 'Marks this incident as confirmed so it is visible to impacted customers and tracked for SLA evaluation.'
            : actionDialog === 'dismiss'
              ? 'Dismisses the incident without generating SLA credits.'
              : 'Marks the incident resolved now and runs backend SLA credit evaluation for eligible subscriptions.'
        }
        confirmLabel={
          actionDialog === 'confirm'
            ? 'Confirm Outage'
            : actionDialog === 'dismiss'
              ? 'Dismiss Incident'
              : 'Resolve & Evaluate'
        }
        variant={actionDialog === 'dismiss' ? 'danger' : 'primary'}
        showNote
        busy={busy}
        onClose={() => setActionDialog(null)}
        onConfirm={handleAction}
      />
    </div>
  )
}
