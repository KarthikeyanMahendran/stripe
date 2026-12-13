import { useCallback, useState } from 'react'
import { BellRing, Copy, Link2, RefreshCw } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type { AlertStatus, CustomerOut } from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { MetricCard } from '../../components/ui/MetricCard'
import { PageHeader, Section } from '../../components/ui/PageHeader'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatDateTime } from '../../utils/format'

const TONE: Record<AlertStatus, 'emerald' | 'amber' | 'rose' | 'slate' | 'indigo'> = {
  sent: 'emerald', pending: 'amber', failed: 'rose', not_configured: 'slate', suppressed: 'indigo',
}
const LABEL: Record<AlertStatus, string> = {
  sent: 'sent', pending: 'retrying', failed: 'failed', not_configured: 'portal only', suppressed: 'shadow mode',
}

export function AlertsPage() {
  const { isAdmin } = useAuth()
  const { pushToast } = useToast()
  const fetcher = useCallback(async () => {
    const [alerts, customers] = await Promise.all([api.listAlerts(), api.listCustomers()])
    return { alerts, customers }
  }, [])
  const { data, loading, error, refresh } = useApiQuery(fetcher)
  const [editing, setEditing] = useState<CustomerOut | null>(null)
  const [url, setUrl] = useState('')
  const [secret, setSecret] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  if (loading) return <LoadingState label="Loading client alerts..." />
  const alerts = data?.alerts ?? []
  const customers = data?.customers ?? []
  const nameOf = (id: string) => customers.find((c) => c.id === id)?.name ?? id.slice(0, 8)

  const saveWebhook = async (value: string | null) => {
    if (!editing) return
    setSaving(true)
    try {
      const out = await api.setAlertWebhook(editing.id, value)
      setSecret(out.signing_secret)
      if (!value) setEditing(null)
      pushToast({ variant: 'success', title: value ? 'Webhook saved' : 'Webhook removed' })
      await refresh()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Not saved', description: describeApiError(err) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Client trust" title="Client alerts"
        subtitle="Clients are told when an outage is confirmed and when it is fixed. Without a webhook they still see it in their portal."
        actions={<button type="button" className="btn-secondary" onClick={() => void refresh()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>} />
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

      <div className="grid gap-4 sm:grid-cols-4">
        <MetricCard title="Sent" value={alerts.filter((a) => a.status === 'sent').length} accent="emerald" icon={<BellRing className="h-4 w-4" />} />
        <MetricCard title="Retrying" value={alerts.filter((a) => a.status === 'pending').length} accent="amber" />
        <MetricCard title="Failed" value={alerts.filter((a) => a.status === 'failed').length} accent="rose" />
        <MetricCard title="Portal only" value={alerts.filter((a) => a.status === 'not_configured').length} />
      </div>

      <Section title="Where each client is alerted" flush>
        <table className="min-w-full text-left text-xs">
          <thead className="table-head"><tr><th className="px-5 py-2.5">Client</th><th className="px-4 py-2.5">Webhook</th><th className="px-5 py-2.5 text-right" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {customers.map((c) => (
              <tr key={c.id}>
                <td className="px-5 py-3"><p className="font-semibold text-slate-900">{c.name}</p><p className="text-slate-500">{c.email}</p></td>
                <td className="px-4 py-3">{c.alert_webhook_configured ? <StatusBadge status="configured" tone="emerald" /> : <StatusBadge status="portal only" tone="slate" />}</td>
                <td className="px-5 py-3 text-right">
                  <button type="button" className="btn-secondary" disabled={!isAdmin} onClick={() => { setEditing(c); setUrl(''); setSecret(null) }}>
                    <Link2 className="h-3.5 w-3.5" /> {c.alert_webhook_configured ? 'Change' : 'Set webhook'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Alert history" flush>
        {alerts.length === 0 ? (
          <div className="p-5"><EmptyState title="No alerts yet" description="Alerts appear when an incident is confirmed or resolved." /></div>
        ) : (
          <table className="min-w-full text-left text-xs">
            <thead className="table-head"><tr><th className="px-5 py-2.5">When</th><th className="px-4 py-2.5">Client</th><th className="px-4 py-2.5">Alert</th><th className="px-4 py-2.5">Message</th><th className="px-5 py-2.5">Delivery</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {alerts.map((a) => (
                <tr key={a.id} className="align-top">
                  <td className="px-5 py-3 whitespace-nowrap text-slate-600">{formatDateTime(a.created_at)}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{nameOf(a.customer_id)}</td>
                  <td className="px-4 py-3">{a.kind === 'incident_confirmed' ? 'Outage confirmed' : 'Service restored'}</td>
                  <td className="max-w-md px-4 py-3 text-slate-600">{a.payload.message}</td>
                  <td className="px-5 py-3">
                    <StatusBadge status={a.status} label={LABEL[a.status]} tone={TONE[a.status]} />
                    {a.last_error ? <p className="mt-1 text-[11px] text-rose-600">{a.last_error} · {a.attempts} attempt(s)</p> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Modal open={editing !== null} title={`Alert webhook for ${editing?.name ?? ''}`} subtitle="BreachBack posts signed JSON here." onClose={() => setEditing(null)}>
        {secret ? (
          <div className="space-y-3 text-xs">
            <p className="text-slate-700">Give this signing secret to the client. It is shown <strong>once</strong>.</p>
            <div className="flex items-center gap-2 rounded-lg border border-gold-200 bg-gold-50 p-3 font-mono text-[11px] break-all text-slate-900">
              {secret}
              <button type="button" aria-label="Copy" className="ml-auto shrink-0 text-gold-700" onClick={() => void navigator.clipboard.writeText(secret)}><Copy className="h-4 w-4" /></button>
            </div>
            <p className="text-slate-500">Verify the <code>breachback-signature</code> header: HMAC-SHA256 of <code>t.body</code> with this secret.</p>
            <button type="button" className="btn-primary" onClick={() => setEditing(null)}>Done</button>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="field-label">Webhook URL</label>
              <input className="field" placeholder="https://client.example.com/breachback" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
            <div className="flex justify-between">
              {editing?.alert_webhook_configured ? <button type="button" className="btn-danger" disabled={saving} onClick={() => void saveWebhook(null)}>Remove webhook</button> : <span />}
              <button type="button" className="btn-primary" disabled={saving || !url.trim()} onClick={() => void saveWebhook(url.trim())}>Save</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
