import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  RefreshCw,
  Server,
  ShieldAlert,
} from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type {
  BatchOut,
  CreditOut,
  IncidentOut,
  IntegrationOut,
  RuleOut,
  ServiceHealthOut,
  ServiceOut,
  SubscriptionOut,
} from '../../api/types'
import { FounderBriefing } from '../../components/founder/FounderBriefing'
import { MetricCard } from '../../components/ui/MetricCard'
import { ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import {
  formatDateTime,
  formatDurationSeconds,
  formatElapsedBetween,
  formatMinorCurrency,
} from '../../utils/format'

interface EvaluationPreviewSummary {
  subscription: SubscriptionOut
  availabilityPercent?: string
  uptimeCommitment?: string | null
  eligibleDowntimeSeconds?: string
  amountMinor?: number | null
  status: string
}

function sumByCurrency(credits: CreditOut[]): Array<{ currency: string; totalMinor: number; count: number }> {
  const map = new Map<string, { totalMinor: number; count: number }>()
  for (const c of credits) {
    const cur = c.currency.toLowerCase()
    const prev = map.get(cur) ?? { totalMinor: 0, count: 0 }
    map.set(cur, { totalMinor: prev.totalMinor + c.amount_minor, count: prev.count + 1 })
  }
  return Array.from(map.entries()).map(([currency, v]) => ({ currency, ...v }))
}

function formatCurrencyTotals(totals: Array<{ currency: string; totalMinor: number }>): string {
  if (totals.length === 0) return '—'
  return totals.map((t) => formatMinorCurrency(t.totalMinor, t.currency)).join(' • ')
}

export function OverviewPage() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)

  const [services, setServices] = useState<ServiceOut[]>([])
  const [healthByService, setHealthByService] = useState<Record<string, ServiceHealthOut>>({})
  const [incidents, setIncidents] = useState<IncidentOut[]>([])
  const [credits, setCredits] = useState<CreditOut[]>([])
  const [settlements, setSettlements] = useState<BatchOut[]>([])
  const [integrations, setIntegrations] = useState<IntegrationOut[]>([])
  const [rules, setRules] = useState<RuleOut[]>([])
  const [previews, setPreviews] = useState<EvaluationPreviewSummary[]>([])

  const loadAll = useCallback(async () => {
    setError(null)
    try {
      const [svcList, incList, credList, batchList, intList, ruleList, subList] = await Promise.all([
        api.listServices(),
        api.listIncidents({ limit: 100 }),
        api.listCredits({ limit: 200 }),
        api.listSettlements(),
        api.listIntegrations(),
        api.listSlaRules(),
        api.listSubscriptions(),
      ])

      const healthEntries = await Promise.all(
        svcList.map(async (s) => {
          try {
            const h = await api.getServiceHealth(s.id)
            return [s.id, h] as const
          } catch {
            return null
          }
        }),
      )
      const healthMap: Record<string, ServiceHealthOut> = {}
      for (const entry of healthEntries) {
        if (entry) healthMap[entry[0]] = entry[1]
      }

      // Fetch current month preview from backend evaluation engine for active subscriptions
      const now = new Date()
      const year = now.getUTCFullYear()
      const month = now.getUTCMonth() + 1
      const previewResults = await Promise.all(
        subList.slice(0, 20).map(async (sub): Promise<EvaluationPreviewSummary> => {
          try {
            const res = await api.previewEvaluation(sub.id, year, month)
            return {
              subscription: sub,
              availabilityPercent: res.breakdown?.availability_percent,
              uptimeCommitment: res.breakdown?.uptime_commitment,
              eligibleDowntimeSeconds: res.breakdown?.eligible_downtime_seconds,
              amountMinor: res.amount_minor,
              status: res.status,
            }
          } catch {
            return { subscription: sub, status: 'error' }
          }
        }),
      )

      setServices(svcList)
      setHealthByService(healthMap)
      setIncidents(incList)
      setCredits(credList)
      setSettlements(batchList)
      setIntegrations(intList)
      setRules(ruleList)
      setPreviews(previewResults)
      setLastSyncedAt(new Date().toISOString())
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  if (loading) return <LoadingState label="Loading provider overview..." />

  const openIncidents = incidents.filter(
    (i) => i.status === 'detected' || i.status === 'verifying' || i.status === 'confirmed',
  )
  const verifiedIncidents = incidents.filter((i) => i.status === 'confirmed')

  const pendingCredits = credits.filter((c) => c.status === 'pending_approval')
  const approvedCredits = credits.filter((c) => c.status === 'approved')
  const appliedCredits = credits.filter((c) => c.status === 'applied')
  const failedCredits = credits.filter((c) => c.status === 'settlement_failed')
  const failedBatches = settlements.filter((b) => b.status === 'failed' || b.status === 'voided')

  const pendingByCur = sumByCurrency(pendingCredits)
  const approvedByCur = sumByCurrency(approvedCredits)
  const appliedByCur = sumByCurrency(appliedCredits)

  // Current period exposure from backend preview evaluations (only subscriptions with preview amounts)
  const exposureByCurMap = new Map<string, number>()
  let totalEligibleDowntimeSeconds = 0
  for (const p of previews) {
    if (typeof p.amountMinor === 'number' && p.amountMinor > 0) {
      const cur = p.subscription.currency.toLowerCase()
      exposureByCurMap.set(cur, (exposureByCurMap.get(cur) ?? 0) + p.amountMinor)
    }
    if (p.eligibleDowntimeSeconds) {
      const s = Number(p.eligibleDowntimeSeconds)
      if (Number.isFinite(s)) totalEligibleDowntimeSeconds += s
    }
  }
  const exposureTotals = Array.from(exposureByCurMap.entries()).map(([currency, totalMinor]) => ({
    currency,
    totalMinor,
  }))

  const stripeIntegration = integrations.find((i) => i.kind === 'stripe')
  const metronomeIntegration = integrations.find((i) => i.kind === 'metronome')

  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id.slice(0, 8)

  const healthyCount = services.filter((s) => healthByService[s.id]?.status === 'healthy').length
  const unhealthyCount = services.filter((s) => healthByService[s.id]?.status === 'unhealthy').length
  const approvedRulesCount = rules.filter((r) => r.versions.some((v) => v.status === 'approved')).length

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Provider Overview</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Backend-confirmed service health, SLA status, open incidents, and ledger exposure
            {lastSyncedAt ? ` • Last synced ${formatDateTime(lastSyncedAt)}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadAll()} /> : null}

      <FounderBriefing />

      <h2 className="pt-2 text-sm font-semibold text-slate-900">Operations</h2>

      {/* Top Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Monitored Services"
          value={`${healthyCount}/${services.length} Healthy`}
          subtitle={
            unhealthyCount > 0
              ? `${unhealthyCount} unhealthy • ${approvedRulesCount} active SLA rules`
              : `${approvedRulesCount} active SLA rules`
          }
          accent={unhealthyCount > 0 ? 'rose' : 'emerald'}
          icon={<Server className="h-4 w-4" />}
        />

        <MetricCard
          title="Open & Verified Incidents"
          value={`${openIncidents.length} Open`}
          subtitle={`${verifiedIncidents.length} confirmed • ${incidents.length} total recorded`}
          accent={openIncidents.length > 0 ? 'amber' : 'slate'}
          icon={<AlertOctagon className="h-4 w-4" />}
        />

        <MetricCard
          title="Eligible Downtime (This Month)"
          value={formatDurationSeconds(totalEligibleDowntimeSeconds)}
          subtitle={
            previews.length > 0
              ? `Across ${previews.length} active subscription preview(s)`
              : 'No active subscriptions'
          }
          accent="indigo"
          icon={<Clock className="h-4 w-4" />}
        />

        <MetricCard
          title="Est. Period Exposure"
          value={formatCurrencyTotals(exposureTotals)}
          subtitle="Backend preview estimate (includes open outages)"
          accent="amber"
          icon={<ShieldAlert className="h-4 w-4" />}
        />
      </div>

      {/* Credit & Integration Summary */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricCard
          title="Pending Approval Credits"
          value={formatCurrencyTotals(pendingByCur)}
          subtitle={`${pendingCredits.length} ledger entry(s) awaiting review`}
          accent="amber"
        />
        <MetricCard
          title="Approved (Ready to Settle)"
          value={formatCurrencyTotals(approvedByCur)}
          subtitle={`${approvedCredits.length} entry(s) queued for Stripe`}
          accent="indigo"
        />
        <MetricCard
          title="Applied to Stripe"
          value={formatCurrencyTotals(appliedByCur)}
          subtitle={`${appliedCredits.length} entry(s) applied`}
          accent="emerald"
        />
      </div>

      {/* Services Health & SLA Status Table */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white shadow-xs xl:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Monitored Services & Current Uptime</h2>
              <p className="text-xs text-slate-500">External endpoint health and current-month SLA availability</p>
            </div>
            <Link
              to="/admin/services"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              Manage services <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Service</th>
                  <th className="px-4 py-3">Health</th>
                  <th className="px-4 py-3">Endpoints</th>
                  <th className="px-4 py-3">Availability / Target</th>
                  <th className="px-4 py-3">Last Probe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {services.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                      No services registered yet. Add a service and external health endpoint to begin monitoring.
                    </td>
                  </tr>
                ) : (
                  services.map((svc) => {
                    const health = healthByService[svc.id]
                    const svcPreviews = previews.filter((p) => p.subscription.service_id === svc.id)
                    const previewWithAvail = svcPreviews.find((p) => p.availabilityPercent !== undefined)
                    const lastProbeAt = health?.endpoints
                      .map((e) => e.last_probed_at)
                      .filter((x): x is string => Boolean(x))
                      .sort()
                      .at(-1)

                    return (
                      <tr key={svc.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3.5 font-medium text-slate-900">
                          <Link to={`/admin/services/${svc.id}`} className="hover:text-indigo-600">
                            {svc.name}
                          </Link>
                          <p className="text-[11px] font-normal text-slate-500">{svc.description || '—'}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={health?.status ?? 'unknown'} />
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-slate-600">
                          {health?.endpoints.length ?? 0} configured
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-slate-700">
                          {previewWithAvail ? (
                            <span>
                              <strong>{previewWithAvail.availabilityPercent}%</strong>
                              {previewWithAvail.uptimeCommitment
                                ? ` / ${previewWithAvail.uptimeCommitment}% SLA`
                                : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400">No active rule/preview</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-slate-500">{formatDateTime(lastProbeAt)}</td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Integration & Sync Health */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Billing & Integrations</h2>
            <Link
              to="/admin/billing"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              Details
            </Link>
          </div>

          <div className="mt-4 space-y-3">
            <div className="rounded-lg border border-slate-200 p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <CreditCard className="h-4 w-4 text-indigo-600" />
                  Stripe Sandbox
                </span>
                {stripeIntegration ? (
                  <StatusBadge status="healthy" label="Connected" />
                ) : (
                  <StatusBadge status="unknown" label="Not connected" />
                )}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {stripeIntegration
                  ? `Webhook secret: ${stripeIntegration.webhook_configured ? 'Configured' : 'Using server env / not set'}`
                  : 'Connect a Stripe test key to settle approved credits.'}
              </p>
            </div>

            {metronomeIntegration ? (
              <div className="rounded-lg border border-slate-200 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">Metronome</span>
                  <StatusBadge status="healthy" label="Enabled" />
                </div>
              </div>
            ) : null}

            <div className="rounded-lg border border-slate-200 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">Sync & Settlement Alerts</span>
                {failedBatches.length + failedCredits.length > 0 ? (
                  <StatusBadge status="failed" label={`${failedBatches.length + failedCredits.length} issues`} />
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Clean
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {failedBatches.length} failed/voided batch(es) • {failedCredits.length} credit(s) awaiting retry
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Recent Open / Verified Incidents */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent Incidents</h2>
            <p className="text-xs text-slate-500">Outages detected by probe workers or reported externally</p>
          </div>
          <Link
            to="/admin/incidents"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            View all incidents <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Service</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Detected</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {incidents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    No incidents recorded.
                  </td>
                </tr>
              ) : (
                incidents.slice(0, 8).map((inc) => (
                  <tr key={inc.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      <Link to={`/admin/incidents/${inc.id}`} className="hover:text-indigo-600">
                        {serviceName(inc.service_id)}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={inc.status} />
                    </td>
                    <td className="px-4 py-3 capitalize text-slate-600">{inc.source}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(inc.started_at)}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-700">
                      {formatElapsedBetween(inc.started_at, inc.ended_at)}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-slate-600">{inc.summary || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
