import { useCallback, useMemo, useState } from 'react'
import { CheckCircle2, Plus, Scale, Sparkles, XCircle } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type { FactValue, PolicyOut, SimulateOut } from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { PageHeader, Section } from '../../components/ui/PageHeader'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatDateTime, formatMinorCurrency, toLocalInputValue } from '../../utils/format'
import { LegRow, NetSummary } from './Flow'
import { EXAMPLE_FACTS, RIDE_POLICY, parseFact } from './template'

type Terms = typeof RIDE_POLICY

function Simulator({ terms }: { terms: Terms }) {
  const events = useMemo(() => [...new Set(terms.rules.map((r) => r.event))], [terms])
  const [event, setEvent] = useState(events[0] ?? '')
  const [facts, setFacts] = useState<Array<[string, string]>>(() => Object.entries(EXAMPLE_FACTS[events[0]] ?? {}).map(([k, v]) => [k, String(v)]))
  const [parties, setParties] = useState(['rider', 'driver'])
  const [result, setResult] = useState<SimulateOut | null>(null)
  const [error, setError] = useState<string | null>(null)

  const pickEvent = (name: string) => {
    setEvent(name)
    setFacts(Object.entries(EXAMPLE_FACTS[name] ?? {}).map(([k, v]) => [k, String(v)]))
    setResult(null)
  }

  const run = async () => {
    setError(null)
    const parsed: Record<string, FactValue> = {}
    facts.filter(([k]) => k.trim()).forEach(([k, v]) => { parsed[k.trim()] = parseFact(v) })
    try {
      setResult(await api.simulatePolicy({ terms, event_type: event, facts: parsed, parties }))
    } catch (err) {
      setError(describeApiError(err))
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-4">
        <div>
          <label className="field-label">Event</label>
          <select className="field" value={event} onChange={(e) => pickEvent(e.target.value)}>
            {events.map((e) => <option key={e} value={e}>{e.replace(/_/g, ' ')}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label">Facts the platform sends (money in paise)</label>
          <div className="space-y-2">
            {facts.map(([k, v], i) => (
              <div key={i} className="flex gap-2">
                <input className="field font-mono text-xs" value={k} onChange={(e) => setFacts(facts.map((f, j) => j === i ? [e.target.value, f[1]] : f))} />
                <input className="field max-w-36 font-mono text-xs" value={v} onChange={(e) => setFacts(facts.map((f, j) => j === i ? [f[0], e.target.value] : f))} />
                <button type="button" aria-label="Remove fact" className="rounded-md px-2 text-slate-400 hover:text-rose-600" onClick={() => setFacts(facts.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            <button type="button" className="text-xs font-semibold text-indigo-600" onClick={() => setFacts([...facts, ['', '']])}>+ Add fact</button>
          </div>
        </div>
        <div>
          <label className="field-label">Parties in the event</label>
          <div className="flex gap-3">
            {['rider', 'driver', 'merchant'].map((p) => (
              <label key={p} className="flex items-center gap-1.5 text-xs capitalize text-slate-700">
                <input type="checkbox" checked={parties.includes(p)} onChange={(e) => setParties(e.target.checked ? [...parties, p] : parties.filter((x) => x !== p))} /> {p}
              </label>
            ))}
          </div>
        </div>
        {error ? <ErrorBanner message={error} /> : null}
        <button type="button" className="btn-gold" onClick={() => void run()}><Sparkles className="h-3.5 w-3.5" /> Simulate</button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
        {result ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <StatusBadge status={result.decision} tone={result.decision === 'adjust' ? 'indigo' : result.decision === 'no_charge' ? 'emerald' : 'amber'} />
              <span className="text-xs text-slate-500">Rule: <span className="font-mono text-slate-800">{result.rule_id ?? '—'}</span></span>
            </div>
            {result.legs.map((l, i) => (
              <LegRow key={i} payer={l.payer} payee={l.payee} amount={l.amount_minor} currency={terms.currency} label={l.label} />
            ))}
            <NetSummary net={result.net} currency={terms.currency} />
            {result.missing.length ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Needs review: missing <span className="font-mono">{result.missing.join(', ')}</span>. Nothing is guessed.
              </p>
            ) : null}
            <ul className="space-y-1 text-xs text-slate-600">{result.explanation.map((e) => <li key={e}>· {e}</li>)}</ul>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center py-10 text-center text-xs text-slate-500">
            <Scale className="h-6 w-6 text-gold-500" />
            <p className="mt-2">Pick an event and simulate to see who pays whom, and why.</p>
          </div>
        )}
      </div>
    </div>
  )
}

export function PoliciesPage() {
  const { isAdmin } = useAuth()
  const { pushToast } = useToast()
  const fetcher = useCallback(() => api.listPolicies(), [])
  const { data, loading, error, refresh } = useApiQuery(fetcher)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('Ride cancellations')
  const [effective, setEffective] = useState(() => toLocalInputValue(new Date(Date.now() - 86400000)))
  const [termsText, setTermsText] = useState(() => JSON.stringify(RIDE_POLICY, null, 2))
  const [busy, setBusy] = useState(false)

  if (loading) return <LoadingState label="Loading policies..." />
  const policies: PolicyOut[] = data ?? []
  const simulatedTerms = (policies[0]?.versions.at(-1)?.terms as Terms | undefined) ?? RIDE_POLICY

  const create = async () => {
    let terms: unknown
    try { terms = JSON.parse(termsText) } catch { return pushToast({ variant: 'error', title: 'Terms are not valid JSON' }) }
    setBusy(true)
    try {
      await api.createPolicy({ name, terms, effective_from: new Date(effective).toISOString() })
      pushToast({ variant: 'success', title: 'Policy drafted', description: 'Approve it before events use it.' })
      setCreating(false)
      await refresh()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Not created', description: describeApiError(err) })
    } finally {
      setBusy(false)
    }
  }

  const decide = async (policy: PolicyOut, versionId: string, decision: 'approve' | 'reject') => {
    try {
      await api.decidePolicy(policy.id, { decision, note: decision === 'approve' ? 'Reviewed' : 'Rejected in review', version_id: versionId })
      pushToast({ variant: 'success', title: decision === 'approve' ? 'Policy approved' : 'Version rejected' })
      await refresh()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Not saved', description: describeApiError(err) })
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Marketplace" title="Cost policies"
        subtitle="Who bears the cost when a booking goes wrong. Rules run in order; the first match decides. A missing fact sends the event to review."
        actions={<button type="button" className="btn-primary" disabled={!isAdmin} onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5" /> New policy</button>} />
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

      <Section title="Simulator" subtitle={policies.length ? 'Using your latest policy version. Nothing is stored.' : 'Using the illustrative ride-hailing template. Nothing is stored.'}>
        <Simulator key={policies[0]?.versions.at(-1)?.id ?? 'template'} terms={simulatedTerms} />
      </Section>

      {policies.length === 0 ? (
        <EmptyState title="No policies yet" description="Create one from the ride-hailing template, approve it, then send events." />
      ) : (
        policies.map((p) => (
          <Section key={p.id} title={p.name} flush>
            <table className="min-w-full text-left text-xs">
              <thead className="table-head"><tr><th className="px-5 py-2.5">Version</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Effective from</th><th className="px-4 py-2.5">Rules</th><th className="px-4 py-2.5">Auto-approve up to</th><th className="px-5 py-2.5" /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {p.versions.map((v) => (
                  <tr key={v.id}>
                    <td className="px-5 py-3 font-semibold">v{v.version}</td>
                    <td className="px-4 py-3"><StatusBadge status={v.status} /></td>
                    <td className="px-4 py-3 text-slate-600">{formatDateTime(v.effective_from)}</td>
                    <td className="px-4 py-3">{v.terms.rules?.length ?? 0}</td>
                    <td className="px-4 py-3 tabular-nums">{formatMinorCurrency(Number(v.terms.auto_approve_max_minor ?? 0), String(v.terms.currency ?? 'inr'))}</td>
                    <td className="px-5 py-3 text-right">
                      {v.status === 'draft' && isAdmin ? (
                        <div className="inline-flex gap-2">
                          <button type="button" className="btn-danger" onClick={() => void decide(p, v.id, 'reject')}><XCircle className="h-3.5 w-3.5" /> Reject</button>
                          <button type="button" className="btn-primary" onClick={() => void decide(p, v.id, 'approve')}><CheckCircle2 className="h-3.5 w-3.5" /> Approve</button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        ))
      )}

      <Modal open={creating} title="New cost policy" subtitle="Starts as a draft. Figures in the template are illustrative." onClose={() => setCreating(false)} maxWidth="max-w-3xl">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="field-label">Name</label><input className="field" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><label className="field-label">Effective from</label><input type="datetime-local" className="field" value={effective} onChange={(e) => setEffective(e.target.value)} /></div>
          </div>
          <div>
            <label className="field-label">Rules (JSON)</label>
            <textarea className="field h-80 font-mono text-[11px]" spellCheck={false} value={termsText} onChange={(e) => setTermsText(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setCreating(false)}>Cancel</button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void create()}>Create draft</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
