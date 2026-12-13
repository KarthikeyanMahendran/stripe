import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, ArrowRight, Bell, CheckCircle2, RefreshCw, ShieldCheck } from 'lucide-react'
import { api } from '../../api/endpoints'
import type { PortalCredit } from '../../api/types'
import { MetricCard } from '../../components/ui/MetricCard'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useApiQuery } from '../../hooks/useApiQuery'
import {
  formatDateTime,
  formatElapsedBetween,
  formatMinorCurrency,
  mapCreditStatusForCustomer,
  mapIncidentStatusForCustomer,
} from '../../utils/format'

function sumCreditsByCurrency(credits: PortalCredit[], status: PortalCredit['status']): string {
  const byCur = new Map<string, number>()
  for (const c of credits) {
    if (c.status !== status) continue
    const cur = c.currency.toLowerCase()
    byCur.set(cur, (byCur.get(cur) ?? 0) + c.amount_minor)
  }
  if (byCur.size === 0) return '—'
  return Array.from(byCur.entries())
    .map(([cur, amt]) => formatMinorCurrency(amt, cur))
    .join(' • ')
}

export function PortalOverviewPage() {
  const fetcher = useCallback(async () => {
    const [services, incidents, credits, invoices] = await Promise.all([
      api.portalStatus(),
      api.portalIncidents(),
      api.portalCredits(),
      api.portalInvoices(),
    ])
    return { services, incidents, credits, invoices }
  }, [])

  const { data, loading, error, refresh } = useApiQuery(fetcher)
  const services = data?.services ?? []
  const incidents = data?.incidents ?? []
  const credits = data?.credits ?? []
  const invoices = data?.invoices ?? null

  if (loading) return <LoadingState label="Loading your SLA portal..." />

  const confirmedIncidents = incidents.filter((i) => i.status === 'confirmed')
  const appliedCredits = credits.filter((c) => c.status === 'applied')
  const approvedCredits = credits.filter((c) => c.status === 'approved')
  const pendingCredits = credits.filter((c) => c.status === 'pending_approval')

  const serviceName = (id: string) => services.find((s) => s.service_id === id)?.name ?? id.slice(0, 8)
  const slaTargetFor = (serviceId: string): string => {
    const match = credits.find((c) => c.service_id === serviceId && c.explanation.uptime_commitment)
    return match?.explanation.uptime_commitment ? `${match.explanation.uptime_commitment}% uptime` : 'Per-SLA terms'
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Service Status & SLA Overview</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Confirmed service incidents, approved SLA invoice credits, and Stripe billing summary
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

      {/* Notifications for Confirmed Incidents & Applied Credits */}
      {(confirmedIncidents.length > 0 || appliedCredits.length > 0) ? (
        <section className="space-y-2">
          {confirmedIncidents.map((inc) => (
            <div
              key={inc.id}
              className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <p className="font-semibold">
                  Confirmed disruption on {serviceName(inc.service_id)} (detected {formatDateTime(inc.started_at)})
                </p>
                <p className="mt-0.5 text-rose-800">{inc.summary || 'Outage verified by monitoring probes.'}</p>
              </div>
            </div>
          ))}
          {appliedCredits.slice(0, 2).map((cred) => (
            <div
              key={cred.id}
              className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
            >
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <p className="font-semibold">
                  Credit applied: {formatMinorCurrency(cred.amount_minor, cred.currency)} for{' '}
                  {serviceName(cred.service_id)}
                </p>
                <p className="mt-0.5 text-emerald-800">Applied to Stripe on {formatDateTime(cred.applied_at)}.</p>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {/* Balances */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricCard
          title="Accumulated Approved Credit Balance"
          value={sumCreditsByCurrency(credits, 'approved')}
          subtitle={`${approvedCredits.length} approved credit(s) awaiting invoice settlement`}
          accent="emerald"
          icon={<ShieldCheck className="h-4 w-4" />}
        />
        <MetricCard
          title="Applied to Stripe Invoices"
          value={sumCreditsByCurrency(credits, 'applied')}
          subtitle={`${appliedCredits.length} credit(s) settled onto invoices`}
          accent="indigo"
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <MetricCard
          title="Under Review (Pending Estimate)"
          value={sumCreditsByCurrency(credits, 'pending_approval')}
          subtitle={`${pendingCredits.length} item(s) awaiting provider review — not confirmed balance`}
          accent="amber"
        />
      </div>

      {/* Subscribed Services & SLA Targets */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Your Subscribed Services</h2>
        </div>
        {services.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No active subscriptions"
              description="No monitored services are mapped to your customer account yet."
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {services.map((svc) => (
              <div key={svc.service_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{svc.name}</p>
                  <p className="text-xs text-slate-500">Applicable SLA target: {slaTargetFor(svc.service_id)}</p>
                </div>
                <StatusBadge status={svc.status} />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Incidents & Quick Credits Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Recent Incidents</h2>
            <Link
              to="/portal/incidents"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              All incidents <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {incidents.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-slate-500">No confirmed incidents on record.</p>
            ) : (
              incidents.slice(0, 4).map((inc) => {
                const mapped = mapIncidentStatusForCustomer(inc.status)
                return (
                  <div key={inc.id} className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">{serviceName(inc.service_id)}</p>
                      <p className="text-slate-500">
                        {formatDateTime(inc.started_at)} • {formatElapsedBetween(inc.started_at, inc.ended_at)}
                      </p>
                    </div>
                    <StatusBadge status={mapped.stage} label={mapped.label} />
                  </div>
                )
              })
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Latest Credits & Invoices</h2>
            <Link
              to="/portal/credits"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              Credit ledger <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {credits.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-slate-500">No credit ledger entries yet.</p>
            ) : (
              credits.slice(0, 4).map((c) => {
                const mapped = mapCreditStatusForCustomer(c.status)
                return (
                  <div key={c.id} className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs">
                    <div>
                      <p className="font-semibold tabular-nums text-slate-900">
                        {formatMinorCurrency(c.amount_minor, c.currency)}
                      </p>
                      <p className="text-slate-500">{serviceName(c.service_id)}</p>
                    </div>
                    <StatusBadge status={mapped.stage} label={mapped.label} />
                  </div>
                )
              })
            )}
          </div>
          {invoices ? (
            <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              {invoices.invoices.length} Stripe invoice(s) • {invoices.credits_applied.length} credit settlement(s) applied
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}
