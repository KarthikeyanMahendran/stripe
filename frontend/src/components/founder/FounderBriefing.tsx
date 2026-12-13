import { useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronRight, Table2 } from 'lucide-react'
import { api } from '../../api/endpoints'
import type { ReportSummary } from '../../api/types'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatMinorCurrency, getCurrencyFractionDigits } from '../../utils/format'

// Validated with the dataviz palette checks (light surface): both pass CVD and contrast.
const SLA = '#3d5a9a'
const GOODWILL = '#c48a2c'
const STATUS = { good: '#0aac23', warning: '#fbb315', critical: '#dc3c3d' }
const TRACK = '#e4e8f0'

const monthLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })

/** Compact money for axes and bar ends: ₹1.2K, ₹45K. Full figures live in tooltips and tables. */
function compact(minor: number, currency: string) {
  const major = minor / 10 ** getCurrencyFractionDigits(currency)
  const symbol = formatMinorCurrency(0, currency).replace(/[\d.,\s]/g, '')
  return `${symbol}${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(major)}`
}

function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? 10 * p
}

function Tip({ tip }: { tip: { x: number; y: number; rows: Array<[string, string, string?]> } | null }) {
  if (!tip) return null
  return (
    <div role="status" className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg"
      style={{ left: tip.x, top: tip.y - 8 }}>
      {tip.rows.map(([value, label, color]) => (
        <div key={label} className="flex items-center gap-2 whitespace-nowrap">
          {color ? <span className="h-0.5 w-3 rounded" style={{ background: color }} /> : null}
          <span className="font-semibold text-slate-900">{value}</span>
          <span className="text-slate-500">{label}</span>
        </div>
      ))}
    </div>
  )
}

function ChartCard({ title, subtitle, table, children }: { title: string; subtitle: string; table: ReactNode; children: ReactNode }) {
  const [showTable, setShowTable] = useState(false)
  return (
    <section className="card flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        <button type="button" onClick={() => setShowTable((s) => !s)} aria-pressed={showTable}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800">
          <Table2 className="h-3.5 w-3.5" /> {showTable ? 'Chart' : 'Table'}
        </button>
      </div>
      <div className="mt-4 flex-1">{showTable ? table : children}</div>
    </section>
  )
}

function CostByMonth({ data }: { data: ReportSummary }) {
  const [tip, setTip] = useState<Parameters<typeof Tip>[0]['tip']>(null)
  const { monthly, currency } = data
  const max = niceMax(Math.max(...monthly.map((m) => m.sla_minor + m.goodwill_minor), 0))
  const ticks = [0, max / 2, max]
  const latest = monthly.at(-1)!
  const latestTotal = latest.sla_minor + latest.goodwill_minor
  const fmt = (v: number) => formatMinorCurrency(v, currency)
  return (
    <ChartCard
      title={latestTotal ? `Downtime cost ${fmt(latestTotal)} this month` : 'No downtime cost this month'}
      subtitle="Approved credits by month: contract credit and goodwill"
      table={
        <table className="w-full text-left text-xs">
          <thead className="table-head"><tr><th className="px-2 py-1.5">Month</th><th className="px-2 py-1.5 text-right">SLA credit</th><th className="px-2 py-1.5 text-right">Goodwill</th><th className="px-2 py-1.5 text-right">Total</th></tr></thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {monthly.map((m) => (
              <tr key={m.month}><td className="px-2 py-1.5">{monthLabel(m.month)}</td><td className="px-2 py-1.5 text-right">{fmt(m.sla_minor)}</td><td className="px-2 py-1.5 text-right">{fmt(m.goodwill_minor)}</td><td className="px-2 py-1.5 text-right font-semibold">{fmt(m.sla_minor + m.goodwill_minor)}</td></tr>
            ))}
          </tbody>
        </table>
      }>
      <div className="mb-3 flex gap-4 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: SLA }} />SLA credit</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: GOODWILL }} />Goodwill</span>
      </div>
      <div className="relative flex gap-2" onMouseLeave={() => setTip(null)}>
        <div className="flex h-40 w-10 shrink-0 flex-col-reverse justify-between text-right text-[10px] tabular-nums text-slate-400">
          {ticks.map((t) => <span key={t} className="-mb-1.5 leading-none">{compact(t, currency)}</span>)}
        </div>
        <div className="relative flex-1">
          <div className="absolute inset-x-0 top-0 flex h-40 flex-col justify-between">
            {ticks.map((t) => <div key={t} className="h-px bg-slate-100" />)}
          </div>
          <div className="relative flex h-40 items-end justify-around">
            {monthly.map((m, i) => {
              const total = m.sla_minor + m.goodwill_minor
              const isLatest = i === monthly.length - 1
              const show = (e: React.MouseEvent | React.FocusEvent) => {
                const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
                const host = (e.currentTarget as HTMLElement).closest('.relative.flex.gap-2')!.getBoundingClientRect()
                setTip({ x: box.left - host.left + box.width / 2, y: box.top - host.top + 0, rows: [
                  [fmt(total), monthLabel(m.month)], [fmt(m.sla_minor), 'SLA credit', SLA], [fmt(m.goodwill_minor), 'Goodwill', GOODWILL]] })
              }
              return (
                <button key={m.month} type="button" aria-label={`${monthLabel(m.month)}: ${fmt(total)}`}
                  onMouseEnter={show} onFocus={show} onBlur={() => setTip(null)}
                  className="group relative flex h-full w-10 flex-col items-center justify-end focus:outline-none">
                  {isLatest && total > 0 ? <span className="mb-1 text-[11px] font-semibold text-slate-800">{compact(total, currency)}</span> : null}
                  <div className="flex w-6 flex-col justify-end gap-[2px] group-hover:opacity-85 group-focus-visible:ring-2 group-focus-visible:ring-gold-300"
                    style={{ height: `${(total / max) * 100}%` }}>
                    {m.goodwill_minor > 0 ? <div className="rounded-t-[4px]" style={{ background: GOODWILL, flexGrow: m.goodwill_minor }} /> : null}
                    {m.sla_minor > 0 ? <div className={m.goodwill_minor > 0 ? '' : 'rounded-t-[4px]'} style={{ background: SLA, flexGrow: m.sla_minor }} /> : null}
                  </div>
                </button>
              )
            })}
          </div>
          <div className="flex justify-around border-t border-slate-200 pt-1.5 text-[11px] text-slate-500">
            {monthly.map((m) => <span key={m.month} className="w-10 text-center">{monthLabel(m.month)}</span>)}
          </div>
        </div>
        <Tip tip={tip} />
      </div>
    </ChartCard>
  )
}

function OutageBudget({ data }: { data: ReportSummary }) {
  const asOf = new Date(data.generated_at)
  const monthMinutes = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() + 1, 0)).getUTCDate() * 1440
  const rows = data.services.map((s) => {
    const allowed = s.commitment_percent === null ? null : monthMinutes * (1 - s.commitment_percent / 100)
    const used = allowed ? s.downtime_minutes / allowed : null
    const level = used === null ? null : used >= 1 ? 'critical' : used >= 0.5 ? 'warning' : 'good'
    return { ...s, allowed, used, level }
  })
  const breached = rows.filter((r) => r.level === 'critical')
  const title = breached.length ? `${breached.length} service${breached.length > 1 ? 's' : ''} over the SLA this month`
    : rows.some((r) => r.level === 'warning') ? 'Close to the SLA limit on some services' : 'All services within their SLA this month'
  return (
    <ChartCard title={title} subtitle="Downtime this month against what each SLA allows"
      table={
        <table className="w-full text-left text-xs">
          <thead className="table-head"><tr><th className="px-2 py-1.5">Service</th><th className="px-2 py-1.5 text-right">Uptime</th><th className="px-2 py-1.5 text-right">SLA</th><th className="px-2 py-1.5 text-right">Down / allowed</th></tr></thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {rows.map((r) => (
              <tr key={r.service_id}><td className="px-2 py-1.5">{r.name}</td><td className="px-2 py-1.5 text-right">{r.availability_percent.toFixed(3)}%</td><td className="px-2 py-1.5 text-right">{r.commitment_percent ?? '—'}{r.commitment_percent ? '%' : ''}</td><td className="px-2 py-1.5 text-right">{r.downtime_minutes} / {r.allowed ? Math.round(r.allowed) : '—'} min</td></tr>
            ))}
          </tbody>
        </table>
      }>
      <ul className="space-y-4">
        {rows.map((r) => (
          <li key={r.service_id}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-medium text-slate-800">
                {r.name}
                {r.open_incident ? <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">down now</span> : null}
              </span>
              <span className="tabular-nums text-slate-600">
                {r.allowed === null ? `${r.downtime_minutes} min down · no uptime target` : `${r.downtime_minutes} of ${Math.round(r.allowed)} min allowed`}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full" style={{ background: TRACK }}
              role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((r.used ?? 0) * 100)} aria-label={`${r.name} downtime budget used`}>
              {r.level ? <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(r.used! * 100, r.downtime_minutes ? 2 : 0))}%`, background: STATUS[r.level as keyof typeof STATUS] }} /> : null}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {r.availability_percent.toFixed(3)}% uptime
              {r.level === 'critical' ? ' · SLA breached, credits due' : r.level === 'warning' ? ' · over half the allowance used' : ''}
            </p>
          </li>
        ))}
      </ul>
    </ChartCard>
  )
}

function ClientsHurt({ data }: { data: ReportSummary }) {
  const [tip, setTip] = useState<Parameters<typeof Tip>[0]['tip']>(null)
  const { clients, currency } = data
  const fmt = (v: number) => formatMinorCurrency(v, currency)
  const max = Math.max(...clients.map((c) => c.sla_minor + c.goodwill_minor), 1)
  const top = clients[0]
  return (
    <ChartCard
      title={top ? `${top.name} was hit hardest` : 'No client affected in 90 days'}
      subtitle="Credit and goodwill per client, last 3 months, with the yearly revenue at stake"
      table={
        <table className="w-full text-left text-xs">
          <thead className="table-head"><tr><th className="px-2 py-1.5">Client</th><th className="px-2 py-1.5 text-right">SLA</th><th className="px-2 py-1.5 text-right">Goodwill</th><th className="px-2 py-1.5 text-right">Yearly revenue</th></tr></thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {clients.map((c) => (
              <tr key={c.customer_id}><td className="px-2 py-1.5">{c.name}</td><td className="px-2 py-1.5 text-right">{fmt(c.sla_minor)}</td><td className="px-2 py-1.5 text-right">{fmt(c.goodwill_minor)}</td><td className="px-2 py-1.5 text-right">{fmt(c.annual_revenue_minor)}</td></tr>
            ))}
          </tbody>
        </table>
      }>
      {clients.length === 0 ? (
        <p className="py-8 text-center text-xs text-slate-500">Nobody has been owed anything recently.</p>
      ) : (
        <ul className="relative space-y-3" onMouseLeave={() => setTip(null)}>
          {clients.map((c) => {
            const total = c.sla_minor + c.goodwill_minor
            const show = (e: React.MouseEvent | React.FocusEvent) => {
              const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
              const host = (e.currentTarget as HTMLElement).closest('ul')!.getBoundingClientRect()
              setTip({ x: box.left - host.left + box.width / 2, y: box.top - host.top, rows: [
                [fmt(total), c.name], [fmt(c.sla_minor), 'SLA credit'], [fmt(c.goodwill_minor), 'Goodwill'], [fmt(c.annual_revenue_minor), 'yearly revenue']] })
            }
            return (
              <li key={c.customer_id}>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-slate-800">{c.name}</span>
                  <span className="shrink-0 text-[11px] text-slate-500">{compact(c.annual_revenue_minor, currency)}/yr at stake</span>
                </div>
                <button type="button" onMouseEnter={show} onFocus={show} onBlur={() => setTip(null)} aria-label={`${c.name}: ${fmt(total)}`}
                  className="mt-1 flex w-full items-center gap-2 focus:outline-none">
                  <span className="h-3 rounded-r-[4px] hover:opacity-85" style={{ width: `${(total / max) * 85}%`, background: SLA }} />
                  <span className="text-[11px] font-semibold tabular-nums text-slate-800">{compact(total, currency)}</span>
                </button>
              </li>
            )
          })}
          <Tip tip={tip} />
        </ul>
      )}
    </ChartCard>
  )
}

function Decisions({ a, currency }: { a: ReportSummary['attention']; currency: string }) {
  const items = [
    a.open_incidents && { to: '/admin/incidents', text: `${a.open_incidents} service${a.open_incidents > 1 ? 's' : ''} down right now`, urgent: true },
    a.credits_pending && { to: '/admin/credits', text: `${a.credits_pending} credit${a.credits_pending > 1 ? 's' : ''} to approve (${formatMinorCurrency(a.credits_pending_minor, currency)})` },
    a.settlements_failed && { to: '/admin/billing', text: `${a.settlements_failed} settlement${a.settlements_failed > 1 ? 's' : ''} failed in Stripe`, urgent: true },
    a.alerts_failed && { to: '/admin/alerts', text: `${a.alerts_failed} client alert${a.alerts_failed > 1 ? 's' : ''} not delivered`, urgent: true },
    a.adjustments_needing_review && { to: '/admin/adjustments', text: `${a.adjustments_needing_review} marketplace event${a.adjustments_needing_review > 1 ? 's' : ''} missing evidence` },
    a.adjustments_pending && { to: '/admin/adjustments', text: `${a.adjustments_pending} marketplace adjustment${a.adjustments_pending > 1 ? 's' : ''} to approve` },
  ].filter(Boolean) as Array<{ to: string; text: string; urgent?: boolean }>
  if (!items.length) {
    return <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Nothing is waiting on you.</p>
  }
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((i) => (
        <Link key={i.text} to={i.to}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${i.urgent ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100' : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'}`}>
          <AlertTriangle className="h-3.5 w-3.5" /> {i.text} <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      ))}
    </div>
  )
}

export function FounderBriefing() {
  const fetcher = useCallback(() => api.reportSummary(), [])
  const { data } = useApiQuery(fetcher)
  if (!data) return null
  const { headline: h, currency } = data
  const fmt = (v: number) => formatMinorCurrency(v, currency)
  const delta = h.cost_this_month_minor - h.cost_last_month_minor
  const share = h.monthly_revenue_minor ? (h.cost_this_month_minor / h.monthly_revenue_minor) * 100 : 0
  const lastMonth = monthLabel(data.monthly.at(-2)?.month ?? data.monthly[0].month)

  return (
    <section className="space-y-4" aria-label="Founder briefing">
      <div className="card overflow-hidden">
        <div className="grid gap-6 bg-indigo-950 px-6 py-6 text-white lg:grid-cols-[1.3fr_1fr]">
          <div>
            <p className="text-xs font-medium text-gold-300">What outages cost you this month</p>
            <p className="mt-1 text-5xl font-semibold tracking-tight">{fmt(h.cost_this_month_minor)}</p>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-indigo-200">
              <span className={`inline-flex items-center gap-1 font-semibold ${delta > 0 ? 'text-rose-300' : delta < 0 ? 'text-emerald-300' : 'text-indigo-200'}`}>
                {delta > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : delta < 0 ? <ArrowDownRight className="h-3.5 w-3.5" /> : null}
                {delta === 0 ? 'Same as' : `${fmt(Math.abs(delta))} ${delta > 0 ? 'more than' : 'less than'}`} {lastMonth}
              </span>
              <span>{share.toFixed(1)}% of monthly revenue</span>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 self-center">
            <div className="rounded-lg bg-white/5 p-3 ring-1 ring-white/10">
              <p className="text-[11px] text-indigo-200">Clients affected</p>
              <p className="mt-0.5 text-2xl font-semibold">{h.clients_affected_this_month}</p>
            </div>
            <div className="rounded-lg bg-white/5 p-3 ring-1 ring-gold-400/30">
              <p className="text-[11px] text-indigo-200">Their yearly revenue</p>
              <p className="mt-0.5 text-2xl font-semibold text-gold-200">{compact(h.revenue_at_risk_minor, currency)}</p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 px-6 py-3.5">
          <span className="text-[11px] font-semibold text-slate-500">Needs your decision</span>
          <Decisions a={data.attention} currency={currency} />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <CostByMonth data={data} />
        <OutageBudget data={data} />
        <ClientsHurt data={data} />
      </div>
    </section>
  )
}
