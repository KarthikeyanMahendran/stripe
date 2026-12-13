import { useCallback } from 'react'
import { RefreshCw, Wallet } from 'lucide-react'
import { api } from '../../api/endpoints'
import { MetricCard } from '../../components/ui/MetricCard'
import { PageHeader, Section } from '../../components/ui/PageHeader'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatDateTime, formatMinorCurrency } from '../../utils/format'

export function PaymentsPage() {
  const fetcher = useCallback(async () => {
    const [payments, customers] = await Promise.all([api.listPayments(), api.listCustomers()])
    return { payments, customers }
  }, [])
  const { data, loading, error, refresh } = useApiQuery(fetcher)
  if (loading) return <LoadingState label="Loading payments..." />
  const payments = data?.payments ?? []
  const nameOf = (id: string) => data?.customers.find((c) => c.id === id)?.name ?? id.slice(0, 8)
  const totals = new Map<string, number>()
  payments.forEach((p) => totals.set(p.currency, (totals.get(p.currency) ?? 0) + p.amount_paid_minor))

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="SLA & billing" title="Payments" subtitle="Paid Stripe invoices, recorded when Stripe confirms them. Amounts are read from Stripe, not from the webhook."
        actions={<button type="button" className="btn-secondary" onClick={() => void refresh()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>} />
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard title="Payments recorded" value={payments.length} accent="indigo" icon={<Wallet className="h-4 w-4" />} />
        {[...totals].map(([currency, total]) => (
          <MetricCard key={currency} title={`Collected (${currency.toUpperCase()})`} value={formatMinorCurrency(total, currency)} accent="gold" />
        ))}
      </div>
      <Section title="Paid invoices" flush>
        {payments.length === 0 ? (
          <div className="p-5"><EmptyState title="No payments yet" description="They appear when Stripe sends invoice.paid with the webhook listener running." /></div>
        ) : (
          <table className="min-w-full text-left text-xs">
            <thead className="table-head"><tr><th className="px-5 py-2.5">Paid</th><th className="px-4 py-2.5">Client</th><th className="px-4 py-2.5">Stripe invoice</th><th className="px-5 py-2.5 text-right">Amount</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-5 py-3 text-slate-600">{formatDateTime(p.paid_at)}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{nameOf(p.customer_id)}</td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600">{p.stripe_invoice_id}</td>
                  <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatMinorCurrency(p.amount_paid_minor, p.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  )
}
