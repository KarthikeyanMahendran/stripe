import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Gift, MessageSquareText, TriangleAlert, Users, Wallet } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type { ImpactClient } from '../../api/types'
import { MetricCard } from '../../components/ui/MetricCard'
import { Modal } from '../../components/ui/Modal'
import { PageHeader, Section } from '../../components/ui/PageHeader'
import { ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatDateTime, formatElapsedBetween, formatMinorCurrency, parseMajorToMinor } from '../../utils/format'

export function IncidentImpactPage() {
  const { id = '' } = useParams<{ id: string }>()
  const { isAdmin, isFinance } = useAuth()
  const { pushToast } = useToast()
  const fetcher = useCallback(async () => {
    const [impact, incident, settings] = await Promise.all([api.incidentImpact(id), api.getIncident(id), api.getSettings()])
    return { impact, incident, settings }
  }, [id])
  const { data, loading, error, refresh } = useApiQuery(fetcher)
  const [message, setMessage] = useState('')
  const [gift, setGift] = useState<ImpactClient | null>(null)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('Sorry for the disruption.')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!data) return
    const timer = window.setTimeout(() => setMessage(data.incident.client_message ?? ''), 0)
    return () => window.clearTimeout(timer)
  }, [data])

  if (loading) return <LoadingState label="Working out who was affected..." />
  if (!data) return <ErrorBanner message={error ?? 'Not found'} onRetry={() => void refresh()} />
  const { impact, incident, settings } = data

  const saveMessage = async () => {
    setBusy(true)
    try {
      await api.setClientMessage(id, message)
      pushToast({ variant: 'success', title: 'Client message saved', description: 'Shown in the portal and in alerts not yet sent.' })
      await refresh()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Not saved', description: describeApiError(err) })
    } finally {
      setBusy(false)
    }
  }

  const offerGoodwill = async () => {
    if (!gift) return
    const minor = parseMajorToMinor(amount, gift.currency)
    if (!minor) return pushToast({ variant: 'error', title: 'Enter an amount' })
    setBusy(true)
    try {
      await api.createGoodwill({ subscription_id: gift.subscription_id, incident_id: id, amount_minor: minor, note,
        idempotency_key: `${id}:${gift.subscription_id}:${minor}:${note}` })
      pushToast({ variant: 'success', title: 'Goodwill created', description: 'It waits for approval in Credits & Ledger.' })
      setGift(null)
      await refresh()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Goodwill not created', description: describeApiError(err) })
    } finally {
      setBusy(false)
    }
  }

  const budget = gift ? settings.goodwill_budget[gift.currency] : undefined

  return (
    <div className="space-y-6">
      <Link to={`/admin/incidents/${id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to incident
      </Link>
      <PageHeader eyebrow="Incident impact" title="Who this outage affected"
        subtitle={`Started ${formatDateTime(impact.started_at)} · ${formatElapsedBetween(impact.started_at, impact.ended_at)}`}
        actions={<StatusBadge status={impact.status} />} />
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

      {impact.totals.map((t) => (
        <div key={t.currency} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard title="Clients affected" value={t.clients} accent="indigo" icon={<Users className="h-4 w-4" />} />
          <MetricCard title="Yearly revenue at risk" value={formatMinorCurrency(t.annual_revenue_minor, t.currency)} accent="rose" icon={<TriangleAlert className="h-4 w-4" />} />
          <MetricCard title="Credit this month (est.)" value={formatMinorCurrency(t.estimated_period_credit_minor, t.currency)} subtitle={`${formatMinorCurrency(t.credit_recorded_minor, t.currency)} linked to this incident`} accent="amber" icon={<Wallet className="h-4 w-4" />} />
          <MetricCard title="Goodwill offered" value={formatMinorCurrency(t.goodwill_minor, t.currency)} accent="gold" icon={<Gift className="h-4 w-4" />} />
        </div>
      ))}

      <Section title="Affected clients" subtitle="The estimate covers every incident this month, not just this one." flush>
        <table className="min-w-full text-left text-xs">
          <thead className="table-head"><tr><th className="px-5 py-2.5">Client</th><th className="px-4 py-2.5">Monthly fee</th><th className="px-4 py-2.5">Yearly revenue</th><th className="px-4 py-2.5">Credit (est.)</th><th className="px-4 py-2.5">Goodwill</th><th className="px-4 py-2.5">Alert</th><th className="px-5 py-2.5" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {impact.clients.map((c) => (
              <tr key={c.subscription_id}>
                <td className="px-5 py-3 font-semibold text-slate-900">{c.customer_name}</td>
                <td className="px-4 py-3 tabular-nums">{formatMinorCurrency(c.monthly_fee_minor, c.currency)}</td>
                <td className="px-4 py-3 tabular-nums">{formatMinorCurrency(c.annual_revenue_minor, c.currency)}</td>
                <td className="px-4 py-3 tabular-nums">{c.estimated_period_credit_minor === null ? <span className="text-slate-400">{c.estimate_status?.replace(/_/g, ' ')}</span> : formatMinorCurrency(c.estimated_period_credit_minor, c.currency)}</td>
                <td className="px-4 py-3 tabular-nums text-gold-600">{formatMinorCurrency(c.goodwill_minor, c.currency)}</td>
                <td className="px-4 py-3">{c.alert_status ? <StatusBadge status={c.alert_status} /> : <span className="text-slate-400">—</span>}</td>
                <td className="px-5 py-3 text-right">
                  <button type="button" className="btn-gold" disabled={!isFinance} onClick={() => { setGift(c); setAmount('') }}>
                    <Gift className="h-3.5 w-3.5" /> Offer goodwill
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Message to clients" subtitle="Shown in the portal and in alerts. Internal notes are never shown to clients.">
        <div className="flex items-start gap-3">
          <MessageSquareText className="mt-2 h-4 w-4 shrink-0 text-slate-400" />
          <textarea className="field min-h-20" maxLength={2000} disabled={!isAdmin} value={message}
            placeholder="Leave empty to use a standard message." onChange={(e) => setMessage(e.target.value)} />
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-500">Internal note: <span className="text-slate-700">{incident.summary || '—'}</span></p>
          <button type="button" className="btn-primary" disabled={!isAdmin || busy} onClick={() => void saveMessage()}>Save message</button>
        </div>
      </Section>

      <Modal open={gift !== null} title={`Goodwill for ${gift?.customer_name ?? ''}`} subtitle="Beyond the contract. Needs approval before it reaches the invoice." onClose={() => setGift(null)}>
        <div className="space-y-4">
          <div className="rounded-lg border border-gold-200 bg-gold-50 px-3 py-2.5 text-xs text-gold-700">
            {budget ? `Monthly budget: ${formatMinorCurrency(budget, gift?.currency)}. ` : 'No goodwill budget for this currency yet: set one in Settings. '}
            No conditions may be attached to goodwill.
          </div>
          <div>
            <label className="field-label">Amount ({gift?.currency.toUpperCase()})</label>
            <input className="field" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="500" />
          </div>
          <div>
            <label className="field-label">Note to the client</label>
            <input className="field" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setGift(null)}>Cancel</button>
            <button type="button" className="btn-gold" disabled={busy} onClick={() => void offerGoodwill()}>Create goodwill</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
