import { useCallback } from 'react'
import { ExternalLink, Info, RefreshCw } from 'lucide-react'
import { api } from '../../api/endpoints'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatDateTime, formatMinorCurrency } from '../../utils/format'

export function PortalInvoicesPage() {
  const fetcher = useCallback(() => api.portalInvoices(), [])
  const { data, loading, error, refresh } = useApiQuery(fetcher)

  if (loading) return <LoadingState label="Loading Stripe invoice summary..." />

  const invoices = data?.invoices ?? []
  const creditsApplied = data?.credits_applied ?? []
  const unlinkedCredits = creditsApplied.filter((c) => !c.stripe_invoice_id)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Invoices & Applied Credits</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Stripe billing summary showing original invoice totals, applied SLA credits, and remaining balances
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

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700 shadow-xs">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
        <p>
          SLA credits reduce eligible Stripe invoice totals via invoice items or credit notes.{' '}
          <strong>Invoice credits are not redeemable as cash refunds.</strong>
        </p>
      </div>

      {!data?.invoices_available ? (
        <EmptyState
          title="Stripe invoice feed unavailable"
          description="Either no Stripe customer ID is linked to your account yet, or the Stripe integration is not currently connected."
        />
      ) : invoices.length === 0 ? (
        <EmptyState
          title="No Stripe invoices found"
          description="Invoices issued for your subscription will appear here along with any applied SLA credits."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Invoice</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Original / Total</th>
                  <th className="px-4 py-3">Applied SLA Credit</th>
                  <th className="px-4 py-3">Remaining Amount</th>
                  <th className="px-4 py-3 text-right">Stripe Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => {
                  const currency = inv.currency ?? 'usd'
                  const appliedItems = creditsApplied.filter((c) => c.stripe_invoice_id === inv.id)
                  const appliedForInvoice = appliedItems.reduce((sum, c) => sum + c.amount_minor, 0)
                  const invoiceItemCredits = appliedItems
                    .filter((c) => c.mechanism === 'invoice_item')
                    .reduce((sum, c) => sum + c.amount_minor, 0)
                  const originalAmount =
                    inv.total !== null ? inv.total + invoiceItemCredits : inv.amount_due

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{inv.number ?? inv.id}</p>
                        <p className="font-mono text-[11px] text-slate-400">{inv.id}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={inv.status ?? 'unknown'} />
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-slate-700">
                        {formatMinorCurrency(originalAmount, currency)}
                      </td>
                      <td className="px-4 py-3.5 font-semibold tabular-nums text-emerald-700">
                        {appliedForInvoice > 0
                          ? `-${formatMinorCurrency(appliedForInvoice, currency)}`
                          : '—'}
                      </td>
                      <td className="px-4 py-3.5 font-bold tabular-nums text-slate-900">
                        {formatMinorCurrency(inv.amount_remaining ?? inv.amount_due, currency)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {inv.hosted_invoice_url ? (
                          <a
                            href={inv.hosted_invoice_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-800"
                          >
                            View invoice <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Applied credits breakdown including carried-forward credits */}
      {creditsApplied.length > 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Applied Credit Settlements</h2>
            {unlinkedCredits.length > 0 ? (
              <p className="text-xs text-slate-500">
                Includes {unlinkedCredits.length} carried-forward invoice item(s) waiting for your next Stripe invoice.
              </p>
            ) : null}
          </div>
          <div className="divide-y divide-slate-100">
            {creditsApplied.map((c, idx) => (
              <div key={idx} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                <div>
                  <p className="font-semibold tabular-nums text-slate-900">
                    {formatMinorCurrency(c.amount_minor, c.currency)}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {c.mechanism} • {c.stripe_invoice_id ? `Invoice ${c.stripe_invoice_id}` : 'Carried to next invoice'}
                  </p>
                </div>
                <span className="text-slate-500">{formatDateTime(c.applied_at)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
