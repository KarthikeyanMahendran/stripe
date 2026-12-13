import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Activity,
  ArrowLeft,
  CalendarClock,
  Info,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type { MaintenanceOut, ServiceHealthOut, ServiceOut } from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { ProbeLatencyChart } from '../../components/ui/ProbeLatencyChart'
import { ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { formatDateTime } from '../../utils/format'

export function ServiceDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { isAdmin } = useAuth()
  const { pushToast } = useToast()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [service, setService] = useState<ServiceOut | null>(null)
  const [health, setHealth] = useState<ServiceHealthOut | null>(null)
  const [maintenance, setMaintenance] = useState<MaintenanceOut[]>([])
  const [probing, setProbing] = useState(false)

  // Add endpoint modal state
  const [endpointModalOpen, setEndpointModalOpen] = useState(false)
  const [epUrl, setEpUrl] = useState('')
  const [epMethod, setEpMethod] = useState<'GET' | 'HEAD' | 'POST'>('GET')
  const [epComponentId, setEpComponentId] = useState('')
  const [epExpectedStatus, setEpExpectedStatus] = useState('200')
  const [epExpectedBody, setEpExpectedBody] = useState('')
  const [epInterval, setEpInterval] = useState('60')
  const [epTimeoutMs, setEpTimeoutMs] = useState('5000')
  const [epFailureThresh, setEpFailureThresh] = useState('3')
  const [epRecoveryThresh, setEpRecoveryThresh] = useState('2')
  const [epProbeSource, setEpProbeSource] = useState('default')
  const [epHeaders, setEpHeaders] = useState<Array<{ key: string; value: string }>>([])
  const [savingEndpoint, setSavingEndpoint] = useState(false)

  // Maintenance modal state
  const [maintModalOpen, setMaintModalOpen] = useState(false)
  const [mStartsAt, setMStartsAt] = useState('')
  const [mEndsAt, setMEndsAt] = useState('')
  const [mAnnouncedAt, setMAnnouncedAt] = useState('')
  const [mDescription, setMDescription] = useState('')
  const [savingMaint, setSavingMaint] = useState(false)

  const loadData = useCallback(async () => {
    if (!id) return
    setError(null)
    try {
      const [svc, h, maint] = await Promise.all([
        api.getService(id),
        api.getServiceHealth(id),
        api.listMaintenance(id),
      ])
      setService(svc)
      setHealth(h)
      setMaintenance(maint)
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleTestProbes = async () => {
    if (!id) return
    setProbing(true)
    try {
      const res = await api.probeService(id)
      const anyFailed = res.some((r) => r.outcome !== 'success')
      pushToast({
        variant: anyFailed ? 'error' : 'success',
        title: `Executed ${res.length} endpoint probe(s)`,
        description: res
          .map((r) => `${r.outcome} (${r.status_code ?? 'no status'}, ${r.latency_ms ?? '—'} ms)`)
          .join(' • '),
      })
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Probe test failed', description: describeApiError(err) })
    } finally {
      setProbing(false)
    }
  }

  const handleCreateEndpoint = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!id) return
    try {
      const parsed = new URL(epUrl.trim())
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        pushToast({ variant: 'error', title: 'Invalid URL', description: 'URL must use http:// or https://' })
        return
      }
    } catch {
      pushToast({ variant: 'error', title: 'Invalid URL', description: 'Enter a valid external URL.' })
      return
    }

    const headerObj: Record<string, string> = {}
    for (const row of epHeaders) {
      if (row.key.trim()) {
        headerObj[row.key.trim()] = row.value
      }
    }

    setSavingEndpoint(true)
    try {
      await api.createEndpoint(id, {
        url: epUrl.trim(),
        component_id: epComponentId || null,
        method: epMethod,
        expected_status: Number.parseInt(epExpectedStatus, 10),
        expected_body: epExpectedBody.trim() || null,
        interval_seconds: Number.parseInt(epInterval, 10),
        timeout_ms: Number.parseInt(epTimeoutMs, 10),
        failure_threshold: Number.parseInt(epFailureThresh, 10),
        recovery_threshold: Number.parseInt(epRecoveryThresh, 10),
        probe_source: epProbeSource.trim() || 'default',
        headers: Object.keys(headerObj).length > 0 ? headerObj : null,
      })
      pushToast({ variant: 'success', title: 'External endpoint registered' })
      setEndpointModalOpen(false)
      setEpUrl('')
      setEpExpectedBody('')
      setEpHeaders([])
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Failed to add endpoint', description: describeApiError(err) })
    } finally {
      setSavingEndpoint(false)
    }
  }

  const handleCreateMaintenance = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!id) return
    setSavingMaint(true)
    try {
      await api.createMaintenance(id, {
        starts_at: new Date(mStartsAt).toISOString(),
        ends_at: new Date(mEndsAt).toISOString(),
        announced_at: mAnnouncedAt ? new Date(mAnnouncedAt).toISOString() : null,
        description: mDescription.trim(),
      })
      pushToast({ variant: 'success', title: 'Maintenance window recorded' })
      setMaintModalOpen(false)
      setMDescription('')
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Failed to record maintenance', description: describeApiError(err) })
    } finally {
      setSavingMaint(false)
    }
  }

  if (loading) return <LoadingState label="Loading service monitoring details..." />
  if (!service && error) return <ErrorBanner message={error} onRetry={() => void loadData()} />
  if (!service) return null

  const endpoints = health?.endpoints ?? []
  const recentProbes = health?.recent_probes ?? []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/admin/services"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Services
          </Link>
          <div className="mt-1.5 flex items-center gap-3">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">{service.name}</h1>
            <StatusBadge status={health?.status ?? 'unknown'} />
          </div>
          <p className="mt-0.5 text-xs text-slate-500">{service.description || 'External monitored service'}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          {isAdmin && endpoints.length > 0 ? (
            <button
              type="button"
              disabled={probing}
              onClick={() => void handleTestProbes()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
            >
              <Activity className="h-3.5 w-3.5" />
              {probing ? 'Testing...' : 'Test Endpoint Probe'}
            </button>
          ) : null}
          {isAdmin ? (
            <button
              type="button"
              onClick={() => setEndpointModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add Health Endpoint
            </button>
          ) : null}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData()} /> : null}

      {/* Configured External Endpoints */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Monitored External Endpoints</h2>
            <p className="text-xs text-slate-500">
              Health checks run independently from BreachBack&apos;s background worker
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <Info className="h-3.5 w-3.5" />
            Endpoint edit/pause/delete APIs are not exposed by the current backend.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Endpoint URL</th>
                <th className="px-4 py-3">Component</th>
                <th className="px-4 py-3">Expectation</th>
                <th className="px-4 py-3">Thresholds & Interval</th>
                <th className="px-4 py-3">Security</th>
                <th className="px-4 py-3">Health & Last Probe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {endpoints.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    No endpoints added yet. Add an externally reachable health-check URL to monitor this service.
                  </td>
                </tr>
              ) : (
                endpoints.map((ep) => {
                  const comp = service.components.find((c) => c.id === ep.component_id)
                  return (
                    <tr key={ep.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <span className="mr-1.5 rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                          {ep.method}
                        </span>
                        <span className="font-mono text-xs text-slate-900">{ep.url}</span>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {comp ? `${comp.name}${comp.region ? ` (${comp.region})` : ''}` : 'Whole service'}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-slate-700">
                        HTTP {ep.expected_status}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-slate-600">
                        {ep.interval_seconds}s interval • {ep.timeout_ms}ms timeout
                        <p className="text-[11px] text-slate-400">
                          Fail after {ep.failure_threshold} • Recover after {ep.recovery_threshold}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {ep.has_headers ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            <Lock className="h-3 w-3" /> Encrypted headers
                          </span>
                        ) : (
                          <span className="text-slate-400">No custom headers</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={ep.health} />
                        <p className="mt-1 text-[11px] text-slate-500">{formatDateTime(ep.last_probed_at)}</p>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Probe Chart & Recent Probe Evidence */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Probe Latency & Recent Checks</h2>
          <p className="text-xs text-slate-500">Latest 50 probe outcomes recorded in Postgres</p>
        </div>

        <ProbeLatencyChart probes={recentProbes} />

        {recentProbes.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Outcome</th>
                  <th className="px-4 py-2.5">HTTP Status</th>
                  <th className="px-4 py-2.5">Latency</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5">Evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentProbes.slice(0, 15).map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2 text-slate-600">{formatDateTime(p.probed_at)}</td>
                    <td className="px-4 py-2">
                      <StatusBadge status={p.outcome} />
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-700">{p.status_code ?? '—'}</td>
                    <td className="px-4 py-2 tabular-nums text-slate-700">
                      {p.latency_ms !== null ? `${p.latency_ms} ms` : '—'}
                    </td>
                    <td className="px-4 py-2 text-slate-500">{p.source}</td>
                    <td className="max-w-xs truncate px-4 py-2 font-mono text-[11px] text-slate-500">
                      {Object.keys(p.evidence).length > 0 ? JSON.stringify(p.evidence) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {/* Maintenance Windows */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Planned Maintenance Windows</h2>
            <p className="text-xs text-slate-500">
              Used by the SLA calculator to determine maintenance exclusions based on rule notice hours
            </p>
          </div>
          {isAdmin ? (
            <button
              type="button"
              onClick={() => setMaintModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <CalendarClock className="h-3.5 w-3.5" /> Add Maintenance Window
            </button>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Window</th>
                <th className="px-4 py-3">Announced At</th>
                <th className="px-4 py-3">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {maintenance.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-5 py-6 text-center text-slate-500">
                    No planned maintenance windows recorded for this service.
                  </td>
                </tr>
              ) : (
                maintenance.map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-3 font-medium text-slate-800">
                      {formatDateTime(m.starts_at)} → {formatDateTime(m.ends_at)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatDateTime(m.announced_at)}</td>
                    <td className="px-4 py-3 text-slate-600">{m.description || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add External Health Endpoint Modal */}
      <Modal
        open={endpointModalOpen}
        title="Register External Health-Check Endpoint"
        subtitle="Enter an externally reachable URL. BreachBack probes it independently via its worker."
        onClose={() => setEndpointModalOpen(false)}
      >
        <form onSubmit={handleCreateEndpoint} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Health Check URL *</label>
            <input
              type="url"
              required
              value={epUrl}
              onChange={(e) => setEpUrl(e.target.value)}
              placeholder="https://api.example-saas.com/health"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">HTTP Method</label>
              <select
                value={epMethod}
                onChange={(e) => setEpMethod(e.target.value as 'GET' | 'HEAD' | 'POST')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="GET">GET</option>
                <option value="HEAD">HEAD</option>
                <option value="POST">POST</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Expected Status</label>
              <input
                type="number"
                min={100}
                max={599}
                required
                value={epExpectedStatus}
                onChange={(e) => setEpExpectedStatus(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Component (optional)</label>
              <select
                value={epComponentId}
                onChange={(e) => setEpComponentId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Whole service</option>
                {service.components.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Interval (s)</label>
              <input
                type="number"
                min={5}
                max={86400}
                required
                value={epInterval}
                onChange={(e) => setEpInterval(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Timeout (ms)</label>
              <input
                type="number"
                min={100}
                max={60000}
                required
                value={epTimeoutMs}
                onChange={(e) => setEpTimeoutMs(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Fail Threshold</label>
              <input
                type="number"
                min={1}
                max={20}
                required
                value={epFailureThresh}
                onChange={(e) => setEpFailureThresh(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Recover Thresh.</label>
              <input
                type="number"
                min={1}
                max={20}
                required
                value={epRecoveryThresh}
                onChange={(e) => setEpRecoveryThresh(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Expected Body Substring (optional)</label>
              <input
                type="text"
                value={epExpectedBody}
                onChange={(e) => setEpExpectedBody(e.target.value)}
                placeholder="e.g., ok"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Probe Source / Region Label</label>
              <input
                type="text"
                value={epProbeSource}
                onChange={(e) => setEpProbeSource(e.target.value)}
                placeholder="default"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Secure Headers */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Custom Request Headers (encrypted at rest by backend)
              </span>
              <button
                type="button"
                onClick={() => setEpHeaders((prev) => [...prev, { key: '', value: '' }])}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
              >
                + Add header
              </button>
            </div>
            {epHeaders.length > 0 ? (
              <div className="mt-2 space-y-2">
                {epHeaders.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Header name (e.g. Authorization)"
                      value={row.key}
                      onChange={(e) =>
                        setEpHeaders((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)),
                        )
                      }
                      className="w-2/5 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                    <input
                      type="password"
                      placeholder="Header value"
                      value={row.value}
                      onChange={(e) =>
                        setEpHeaders((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)),
                        )
                      }
                      className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setEpHeaders((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-slate-400 hover:text-rose-600"
                      aria-label="Remove header"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEndpointModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEndpoint}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingEndpoint ? 'Saving...' : 'Register Endpoint'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Maintenance Window Modal */}
      <Modal
        open={maintModalOpen}
        title="Add Planned Maintenance Window"
        subtitle="Maintenance announced ahead of rule notice hours may be excluded from downtime calculations."
        onClose={() => setMaintModalOpen(false)}
      >
        <form onSubmit={handleCreateMaintenance} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Starts At *</label>
              <input
                type="datetime-local"
                required
                value={mStartsAt}
                onChange={(e) => setMStartsAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Ends At *</label>
              <input
                type="datetime-local"
                required
                value={mEndsAt}
                onChange={(e) => setMEndsAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Announced At (optional, defaults to now)</label>
            <input
              type="datetime-local"
              value={mAnnouncedAt}
              onChange={(e) => setMAnnouncedAt(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Description</label>
            <input
              type="text"
              value={mDescription}
              onChange={(e) => setMDescription(e.target.value)}
              placeholder="Database primary upgrade"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setMaintModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingMaint}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingMaint ? 'Saving...' : 'Save Maintenance'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
