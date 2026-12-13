import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FlaskConical, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type { BacktestOut, SlaTerms } from '../../api/types'
import { PageHeader, Section } from '../../components/ui/PageHeader'
import { ErrorBanner } from '../../components/ui/StatePanel'
import { formatDurationSeconds, formatMinorCurrency, parseMajorToMinor, toLocalInputValue } from '../../utils/format'

type Mode = 'per_minute' | 'threshold'
const daysAgo = (d: number, h = 10) => {
  const t = new Date()
  t.setDate(t.getDate() - d)
  t.setHours(h, 0, 0, 0)
  return t
}
const plusMinutes = (date: Date, m: number) => new Date(date.getTime() + m * 60000)

export function BacktestPanel() {
  const [currency, setCurrency] = useState('inr')
  const [timezone, setTimezone] = useState('Asia/Kolkata')
  const [mode, setMode] = useState<Mode>('per_minute')
  const [rate, setRate] = useState('50')
  const [commitment, setCommitment] = useState('99.9')
  const [tiers, setTiers] = useState([{ below: '99.9', percent: '10' }, { below: '99', percent: '25' }])
  const [capPercent, setCapPercent] = useState('50')
  const [clients, setClients] = useState([{ name: 'Acme Ltd', fee: '5000' }, { name: 'Globex', fee: '2000' }])
  const [outages, setOutages] = useState(() => [
    { start: toLocalInputValue(daysAgo(20)), end: toLocalInputValue(plusMinutes(daysAgo(20), 12)) },
    { start: toLocalInputValue(daysAgo(11, 15)), end: toLocalInputValue(plusMinutes(daysAgo(11, 15), 45)) },
  ])
  const [result, setResult] = useState<BacktestOut | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)

  const run = async () => {
    setError(null)
    const terms: SlaTerms = { currency, timezone }
    if (mode === 'per_minute') {
      const minor = parseMajorToMinor(rate, currency)
      if (minor === null || minor <= 0) return setError('Enter a valid rate per minute.')
      terms.per_minute = { rate_minor: String(minor) }
    } else {
      terms.uptime_commitment = commitment
      terms.threshold = { tiers: tiers.map((t) => ({ below: t.below, percent: t.percent })) }
    }
    if (capPercent.trim()) terms.caps = { monthly_fee_percent: capPercent.trim() }
    const parsedClients = clients.map((c) => ({ name: c.name.trim(), monthly_fee_minor: parseMajorToMinor(c.fee, currency) }))
    if (parsedClients.some((c) => !c.name || c.monthly_fee_minor === null)) return setError('Each client needs a name and a valid monthly fee.')
    setRunning(true)
    try {
      setResult(await api.backtest({
        terms,
        clients: parsedClients.map((c) => ({ name: c.name, monthly_fee_minor: c.monthly_fee_minor as number })),
        outages: outages.map((o) => ({ start: new Date(o.start).toISOString(), end: new Date(o.end).toISOString() })),
      }))
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[1.1fr_1fr]">
      <div className="space-y-5">
        <Section title="1. Your SLA terms" subtitle="As written in your contract. Nothing is stored.">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="field-label">Currency</label>
              <input className="field" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toLowerCase())} />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Timezone</label>
              <input className="field" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            </div>
          </div>
          <div className="mt-4 inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            {(['per_minute', 'threshold'] as Mode[]).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${mode === m ? 'bg-white text-indigo-900 shadow-sm' : 'text-slate-500'}`}>
                {m === 'per_minute' ? 'Per-minute credit' : 'Monthly uptime tiers'}
              </button>
            ))}
          </div>
          {mode === 'per_minute' ? (
            <div className="mt-4 max-w-xs">
              <label className="field-label">Credit per minute of downtime ({currency.toUpperCase()})</label>
              <input className="field" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="max-w-xs">
                <label className="field-label">Uptime commitment %</label>
                <input className="field" value={commitment} onChange={(e) => setCommitment(e.target.value)} />
              </div>
              {tiers.map((t, i) => (
                <div key={i} className="flex items-end gap-3">
                  <div><label className="field-label">Below %</label><input className="field" value={t.below} onChange={(e) => setTiers(tiers.map((x, j) => j === i ? { ...x, below: e.target.value } : x))} /></div>
                  <div><label className="field-label">Credit % of fee</label><input className="field" value={t.percent} onChange={(e) => setTiers(tiers.map((x, j) => j === i ? { ...x, percent: e.target.value } : x))} /></div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 max-w-xs">
            <label className="field-label">Monthly cap (% of fee, optional)</label>
            <input className="field" value={capPercent} onChange={(e) => setCapPercent(e.target.value)} />
          </div>
        </Section>

        <Section title="2. Clients" actions={<button type="button" className="btn-secondary" onClick={() => setClients([...clients, { name: '', fee: '' }])}><Plus className="h-3.5 w-3.5" /> Add</button>}>
          <div className="space-y-2.5">
            {clients.map((c, i) => (
              <div key={i} className="flex items-center gap-2.5">
                <input className="field" placeholder="Client name" value={c.name} onChange={(e) => setClients(clients.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                <input className="field max-w-40" placeholder="Monthly fee" value={c.fee} onChange={(e) => setClients(clients.map((x, j) => j === i ? { ...x, fee: e.target.value } : x))} />
                <button type="button" aria-label="Remove client" disabled={clients.length === 1} onClick={() => setClients(clients.filter((_, j) => j !== i))} className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        </Section>

        <Section title="3. Past outages" subtitle="Start and end, in your local time."
          actions={<button type="button" className="btn-secondary" onClick={() => setOutages([...outages, { start: toLocalInputValue(daysAgo(3)), end: toLocalInputValue(plusMinutes(daysAgo(3), 20)) }])}><Plus className="h-3.5 w-3.5" /> Add</button>}>
          <div className="space-y-2.5">
            {outages.map((o, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2.5">
                <input type="datetime-local" className="field max-w-56" value={o.start} onChange={(e) => setOutages(outages.map((x, j) => j === i ? { ...x, start: e.target.value } : x))} />
                <span className="text-xs text-slate-400">to</span>
                <input type="datetime-local" className="field max-w-56" value={o.end} onChange={(e) => setOutages(outages.map((x, j) => j === i ? { ...x, end: e.target.value } : x))} />
                <button type="button" aria-label="Remove outage" onClick={() => setOutages(outages.filter((_, j) => j !== i))} className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        </Section>

        {error ? <ErrorBanner message={error} /> : null}
        <button type="button" onClick={() => void run()} disabled={running} className="btn-gold w-full py-2.5 text-sm">
          <FlaskConical className="h-4 w-4" /> {running ? 'Calculating…' : 'Run backtest'}
        </button>
      </div>

      <div className="space-y-5">
        {result ? (
          <>
            <div className="card overflow-hidden">
              <div className="bg-indigo-950 px-6 py-6 text-white">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-300">You would have owed</p>
                <p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums">{formatMinorCurrency(result.total_minor, result.currency)}</p>
                <p className="mt-2 text-xs text-indigo-200">across {result.clients.length} client(s) and {outages.length} outage(s)</p>
              </div>
              <ul className="space-y-1 px-6 py-4 text-xs text-slate-500">
                {result.notes.map((n) => <li key={n}>· {n}</li>)}
              </ul>
            </div>
            {result.clients.map((c) => (
              <Section key={c.name} title={c.name} subtitle={`Monthly fee ${formatMinorCurrency(c.monthly_fee_minor, result.currency)}`}
                actions={<span className="text-sm font-semibold text-gold-600 tabular-nums">{formatMinorCurrency(c.total_minor, result.currency)}</span>} flush>
                <table className="min-w-full text-left text-xs">
                  <thead className="table-head"><tr><th className="px-5 py-2.5">Month</th><th className="px-4 py-2.5">Availability</th><th className="px-4 py-2.5">Downtime</th><th className="px-4 py-2.5">Caps</th><th className="px-5 py-2.5 text-right">Credit</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {c.months.map((m) => (
                      <tr key={`${m.year}-${m.month}`}>
                        <td className="px-5 py-3 font-medium text-slate-800">{new Date(Date.UTC(m.year, m.month - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
                        <td className="px-4 py-3 tabular-nums">{Number(m.availability_percent).toFixed(3)}%</td>
                        <td className="px-4 py-3">{formatDurationSeconds(m.eligible_downtime_seconds)}</td>
                        <td className="px-4 py-3 text-slate-500">{m.caps_applied.join(', ') || '—'}</td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatMinorCurrency(m.amount_minor, result.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Section>
            ))}
          </>
        ) : (
          <div className="card flex flex-col items-center justify-center px-8 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gold-50 text-gold-600"><FlaskConical className="h-5 w-5" /></div>
            <p className="mt-4 text-sm font-semibold text-slate-900">Your exposure, before anything is connected</p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">Enter your terms, clients and past outages. The same engine that calculates live credits shows what each client was owed.</p>
          </div>
        )}
      </div>
    </div>
  )
}

export function BacktestPage() {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Client trust" title="Backtest" subtitle="Run your contract terms over past outages to see what clients were owed. Nothing is stored." />
      <BacktestPanel />
    </div>
  )
}

export function PublicBacktestPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-indigo-950">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5 text-white">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-gold-300 ring-1 ring-gold-400/40"><ShieldCheck className="h-4 w-4" /></div>
            <span className="font-bold tracking-tight">BreachBack</span>
          </div>
          <Link to="/login" className="text-xs font-semibold text-gold-300 hover:text-gold-200">Sign in</Link>
        </div>
      </header>
      <div className="mx-auto max-w-7xl space-y-6 p-6">
        <PageHeader eyebrow="No account needed" title="What would your SLA have cost you?"
          subtitle="Try BreachBack on your own history before giving it any access. Nothing you enter is stored." />
        <BacktestPanel />
      </div>
    </div>
  )
}
