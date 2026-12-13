import { useCallback, useState } from 'react'
import { CheckCircle2, ClipboardCheck, Hourglass, Plus, RefreshCw, Workflow, XCircle } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type { AdjustmentStatus, FactValue, MarketplaceEventOut } from '../../api/types'
import { MetricCard } from '../../components/ui/MetricCard'
import { Modal } from '../../components/ui/Modal'
import { PageHeader, Section } from '../../components/ui/PageHeader'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatDateTime, formatMinorCurrency, toLocalInputValue } from '../../utils/format'
import { LegRow, NetSummary } from './Flow'
import { EXAMPLE_FACTS, parseFact } from './template'

const TONE: Record<AdjustmentStatus, 'emerald' | 'amber' | 'rose' | 'slate' | 'indigo'> = {
  approved: 'emerald', pending_approval: 'amber', needs_review: 'rose', rejected: 'slate', not_required: 'indigo',
}

export function AdjustmentsPage() {
  const { isAdmin, isFinance } = useAuth()
  const { pushToast } = useToast()
  const fetcher = useCallback(async () => {
    const [events, policies] = await Promise.all([api.listEvents(), api.listPolicies()])
    return { events, policies }
  }, [])
  const { data, loading, error, refresh } = useApiQuery(fetcher)
  const [openId, setOpenId] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [missing, setMissing] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState(() => ({ policy_id: '', external_id: '', event_type: 'rider_cancelled', occurred_at: toLocalInputValue(new Date()),
    facts: JSON.stringify(EXAMPLE_FACTS.rider_cancelled, null, 2), parties: JSON.stringify({ rider: 'rider_42', driver: 'driver_7' }, null, 2) }))

  if (loading) return <LoadingState label="Loading events..." />
  const events: MarketplaceEventOut[] = data?.events ?? []
  const policies = data?.policies ?? []
  const open = events.find((e) => e.id === openId) ?? null
  const count = (s: AdjustmentStatus) => events.filter((e) => e.adjustment?.status === s).length

  const act = async (fn: () => Promise<unknown>, title: string) => {
    setBusy(true)
    try {
      await fn()
      pushToast({ variant: 'success', title })
      await refresh()
      return true
    } catch (err) {
      pushToast({ variant: 'error', title: 'Not saved', description: describeApiError(err) })
      return false
    } finally {
      setBusy(false)
    }
  }

  const record = async () => {
    let facts: Record<string, FactValue>, parties: Record<string, string>
    try { facts = JSON.parse(form.facts); parties = JSON.parse(form.parties) } catch { return pushToast({ variant: 'error', title: 'Facts and parties must be JSON' }) }
    const ok = await act(() => api.recordEvent({ policy_id: form.policy_id || policies[0]?.id, external_id: form.external_id || `trip-${Date.now()}`,
      event_type: form.event_type, occurred_at: new Date(form.occurred_at).toISOString(), facts, parties }), 'Event recorded')
    if (ok) setRecording(false)
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Marketplace" title="Events & adjustments"
        subtitle="Each booking event is decided by the policy in force when it happened. Amounts always balance; no money moves from here yet."
        actions={<>
          <button type="button" className="btn-secondary" onClick={() => void refresh()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
          <button type="button" className="btn-primary" disabled={!isAdmin || policies.length === 0} onClick={() => setRecording(true)}><Plus className="h-3.5 w-3.5" /> Record event</button>
        </>} />
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard title="Need review" value={count('needs_review')} subtitle="Missing facts or no rule" accent="rose" icon={<Hourglass className="h-4 w-4" />} />
        <MetricCard title="Awaiting approval" value={count('pending_approval')} accent="amber" icon={<ClipboardCheck className="h-4 w-4" />} />
        <MetricCard title="Approved" value={count('approved')} accent="emerald" icon={<CheckCircle2 className="h-4 w-4" />} />
        <MetricCard title="No charge" value={count('not_required')} accent="indigo" icon={<Workflow className="h-4 w-4" />} />
      </div>

      <Section title="Events" flush>
        {events.length === 0 ? (
          <div className="p-5"><EmptyState title="No events yet" description={policies.length ? 'Record an event, or send one from your platform to POST /api/events.' : 'Create and approve a policy first.'} /></div>
        ) : (
          <table className="min-w-full text-left text-xs">
            <thead className="table-head"><tr><th className="px-5 py-2.5">When</th><th className="px-4 py-2.5">Booking</th><th className="px-4 py-2.5">Event</th><th className="px-4 py-2.5">Rule</th><th className="px-4 py-2.5">Moves</th><th className="px-5 py-2.5">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {events.map((e) => (
                <tr key={e.id} onClick={() => { setOpenId(e.id); setMissing({}); setNote('') }} className="cursor-pointer hover:bg-gold-50/40">
                  <td className="px-5 py-3 text-slate-600">{formatDateTime(e.occurred_at)}</td>
                  <td className="px-4 py-3 font-mono text-[11px]">{e.external_id}</td>
                  <td className="px-4 py-3 capitalize">{e.event_type.replace(/_/g, ' ')}</td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600">{e.adjustment?.rule_id ?? '—'}</td>
                  <td className="px-4 py-3 font-semibold tabular-nums">{e.adjustment ? formatMinorCurrency(e.adjustment.total_minor, e.adjustment.currency) : '—'}</td>
                  <td className="px-5 py-3">{e.adjustment ? <StatusBadge status={e.adjustment.status} tone={TONE[e.adjustment.status]} /> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Modal open={open !== null} title={open ? `${open.event_type.replace(/_/g, ' ')} · ${open.external_id}` : ''} subtitle={open ? formatDateTime(open.occurred_at) : ''} onClose={() => setOpenId(null)} maxWidth="max-w-2xl">
        {open?.adjustment ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <StatusBadge status={open.adjustment.status} tone={TONE[open.adjustment.status]} />
              {open.adjustment.snapshot.auto_approved ? <span className="text-[11px] text-slate-500">Auto-approved within the policy limit</span> : null}
            </div>
            <div className="space-y-2">
              {open.adjustment.legs.length ? open.adjustment.legs.map((l, i) => (
                <LegRow key={i} payer={l.payer_role} payee={l.payee_role} payerRef={l.payer_ref} payeeRef={l.payee_ref} amount={l.amount_minor} currency={l.currency} label={l.label} />
              )) : null}
              <NetSummary net={open.adjustment.snapshot.net ?? {}} currency={open.adjustment.currency} />
            </div>
            <div>
              <p className="field-label">Why</p>
              <ul className="space-y-1 text-xs text-slate-600">{(open.adjustment.snapshot.explanation ?? []).map((x) => <li key={x}>· {x}</li>)}</ul>
            </div>
            <div>
              <p className="field-label">Facts received</p>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(open.facts).map(([k, v]) => <span key={k} className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-700">{k}: {String(v)}</span>)}
              </div>
            </div>

            {open.adjustment.status === 'needs_review' && (open.adjustment.snapshot.missing ?? []).length ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-xs font-semibold text-amber-900">Missing evidence. Facts already given cannot be changed.</p>
                <div className="mt-3 space-y-2">
                  {(open.adjustment.snapshot.missing ?? []).filter((m) => !m.startsWith('party:')).map((m) => (
                    <div key={m} className="flex items-center gap-2">
                      <span className="w-44 font-mono text-[11px] text-amber-900">{m}</span>
                      <input className="field max-w-40" value={missing[m] ?? ''} onChange={(e) => setMissing({ ...missing, [m]: e.target.value })} />
                    </div>
                  ))}
                </div>
                <button type="button" className="btn-primary mt-3" disabled={!isAdmin || busy || !Object.values(missing).some((v) => v.trim())}
                  onClick={() => void act(() => api.addEventFacts(open.id, Object.fromEntries(Object.entries(missing).filter(([, v]) => v.trim()).map(([k, v]) => [k, parseFact(v)]))), 'Facts added and re-evaluated')}>
                  Add facts and re-evaluate
                </button>
              </div>
            ) : null}

            {open.adjustment.status === 'pending_approval' ? (
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <input className="field" placeholder="Note (required to reject)" value={note} onChange={(e) => setNote(e.target.value)} />
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-danger" disabled={!isFinance || busy} onClick={() => void act(() => api.rejectAdjustment(open.adjustment!.id, note), 'Adjustment rejected')}><XCircle className="h-3.5 w-3.5" /> Reject</button>
                  <button type="button" className="btn-primary" disabled={!isFinance || busy} onClick={() => void act(() => api.approveAdjustment(open.adjustment!.id, note), 'Adjustment approved')}><CheckCircle2 className="h-3.5 w-3.5" /> Approve</button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <Modal open={recording} title="Record a booking event" subtitle="Usually sent by your platform. A repeated booking id returns the original." onClose={() => setRecording(false)} maxWidth="max-w-2xl">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="field-label">Policy</label>
              <select className="field" value={form.policy_id || policies[0]?.id} onChange={(e) => setForm({ ...form, policy_id: e.target.value })}>
                {policies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div><label className="field-label">Booking id</label><input className="field" placeholder="auto" value={form.external_id} onChange={(e) => setForm({ ...form, external_id: e.target.value })} /></div>
            <div>
              <label className="field-label">Event</label>
              <select className="field" value={form.event_type} onChange={(e) => setForm({ ...form, event_type: e.target.value, facts: JSON.stringify(EXAMPLE_FACTS[e.target.value] ?? {}, null, 2) })}>
                {Object.keys(EXAMPLE_FACTS).map((k) => <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>)}
              </select>
            </div>
            <div><label className="field-label">Happened at</label><input type="datetime-local" className="field" value={form.occurred_at} onChange={(e) => setForm({ ...form, occurred_at: e.target.value })} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="field-label">Facts (JSON, money in paise)</label><textarea className="field h-40 font-mono text-[11px]" value={form.facts} onChange={(e) => setForm({ ...form, facts: e.target.value })} /></div>
            <div><label className="field-label">Parties (JSON)</label><textarea className="field h-40 font-mono text-[11px]" value={form.parties} onChange={(e) => setForm({ ...form, parties: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setRecording(false)}>Cancel</button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void record()}>Record and decide</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
