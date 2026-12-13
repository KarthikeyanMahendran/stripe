import { useCallback } from 'react'
import { CheckCircle2, Info, RefreshCw, ShieldCheck } from 'lucide-react'
import { api } from '../../api/endpoints'
import type { PortalCredit } from '../../api/types'
import { MetricCard } from '../../components/ui/MetricCard'
import { ProgressPipeline } from '../../components/ui/ProgressPipeline'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useApiQuery } from '../../hooks/useApiQuery'
import {
  formatDateTime,
  formatDurationSeconds,
  formatMinorCurrency,
  formatMonthLabel,
  mapCreditStatusForCustomer,
} from '../../utils/format'

const CUSTOMER_CREDIT_STAGES = ['detected', 'under review', 'approved', 'applied']

function sumByStatus(credits: PortalCredit[], status: PortalCredit['status']): string {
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

export function PortalCreditsPage() {
  const fetcher = useCallback(async () => {
    const [credits, services] = await Promise.all([api.portalCredits(), api.portalStatus()])
    return { credits, services }
  }, [])

  const { data, loading, error, refresh } = useApiQuery(fetcher)
  const credits = data?.credits ?? []
  const services = data?.services ?? []

  const serviceName = (id: string) => services.find((s) => s.service_id === id)?.name ?? id.slice(0, 8)

  if (loading) return <LoadingState label="Loading your SLA credit ledger..." />

  const approvedCount = credits.filter((c) => c.status === 'approved').length
  const appliedCount = credits.filter((c) => c.status === 'applied').length
  const pendingCount = credits.filter((c) => c.status === 'pending_approval').length

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">SLA Credit Ledger</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Transparent calculation breakdown for each verified SLA breach credit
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricCard
          title="Accumulated Approved Balance"
          value={sumByStatus(credits, 'approved')}
          subtitle={`${approvedCount} approved credit(s) ready for invoice offset`}
          accent="emerald"
          icon={<ShieldCheck className="h-4 w-4" />}
        />
        <MetricCard
          title="Applied to Invoices"
          value={sumByStatus(credits, 'applied')}
          subtitle={`${appliedCount} credit(s) settled in Stripe`}
          accent="indigo"
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <MetricCard
          title="Under Review (Pending Estimate)"
          value={sumByStatus(credits, 'pending_approval')}
          subtitle={`${pendingCount} awaiting provider approval — NOT confirmed funds`}
          accent="amber"
        />
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <p>
          Pending credits (<strong>under review</strong>) are provisional estimates awaiting provider approval and are excluded from your accumulated approved balance. Approved credits apply strictly toward Stripe invoices and are <strong>not cash refunds</strong>.
        </p>
      </div>

      {credits.length === 0 ? (
        <EmptyState
          title="No credit ledger entries yet"
          description="Eligible SLA credits appear here once outages are evaluated by the SLA engine."
        />
      ) : (
        <div className="space-y-4">
          {credits.map((c) => {
            const mapped = mapCreditStatusForCustomer(c.status)
            const exp = c.explanation
            return (
              <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-lg font-bold tabular-nums text-slate-900">
                        {formatMinorCurrency(c.amount_minor, c.currency)}
                      </span>
                      <StatusBadge status={mapped.stage} label={mapped.label} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Service: <strong>{serviceName(c.service_id)}</strong> • Billing period:{' '}
                      {formatMonthLabel(c.period_start)} • Recorded {formatDateTime(c.created_at)}
                      {c.applied_at ? ` • Applied ${formatDateTime(c.applied_at)}` : ''}
                    </p>
                  </div>
                </div>

                {['detected', 'under review', 'approved', 'applied'].includes(mapped.label) ? (
                  <ProgressPipeline stages={CUSTOMER_CREDIT_STAGES} current={mapped.label} />
                ) : null}

                {/* Calculation Explanation */}
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-4">
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Measured Availability</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {exp.availability_percent ? `${exp.availability_percent}%` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">SLA Target</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {exp.uptime_commitment ? `${exp.uptime_commitment}%` : 'Per-minute SLA'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Eligible Downtime</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {formatDurationSeconds(exp.eligible_downtime_seconds)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">Caps Applied</span>
                    <span className="font-medium text-slate-800">
                      {exp.caps_applied && exp.caps_applied.length > 0 ? exp.caps_applied.join(', ') : 'None'}
                    </span>
                  </div>
                </div>

                {exp.note ? (
                  <p className="text-xs italic text-slate-600">Note: {exp.note}</p>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
