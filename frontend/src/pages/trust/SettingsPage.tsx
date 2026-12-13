import { useCallback, useEffect, useState } from 'react'
import { EyeOff, Gift, Plus, Trash2 } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import { PageHeader, Section } from '../../components/ui/PageHeader'
import { ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { useApiQuery } from '../../hooks/useApiQuery'
import { formatMinorCurrency, getCurrencyFractionDigits, parseMajorToMinor } from '../../utils/format'

const toMajor = (minor: number, currency: string) => String(minor / 10 ** getCurrencyFractionDigits(currency))

export function SettingsPage() {
  const { isAdmin } = useAuth()
  const { pushToast } = useToast()
  const fetcher = useCallback(() => api.getSettings(), [])
  const { data, loading, error, refresh } = useApiQuery(fetcher)
  const [budgets, setBudgets] = useState<Array<{ currency: string; amount: string }>>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!data) return
    const rows = Object.entries(data.goodwill_budget).map(([currency, minor]) => ({ currency, amount: toMajor(minor, currency) }))
    const timer = window.setTimeout(() => setBudgets(rows.length ? rows : [{ currency: 'inr', amount: '' }]), 0)
    return () => window.clearTimeout(timer)
  }, [data])

  const save = async (payload: Parameters<typeof api.updateSettings>[0], message: string) => {
    setSaving(true)
    try {
      await api.updateSettings(payload)
      window.dispatchEvent(new Event('breachback:settings'))
      pushToast({ variant: 'success', title: message })
      await refresh()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Not saved', description: describeApiError(err) })
    } finally {
      setSaving(false)
    }
  }

  const saveBudgets = () => {
    const out: Record<string, number> = {}
    for (const b of budgets) {
      if (!b.currency.trim() && !b.amount.trim()) continue
      const minor = parseMajorToMinor(b.amount || '0', b.currency)
      if (!/^[a-z]{3}$/.test(b.currency) || minor === null) {
        pushToast({ variant: 'error', title: 'Check the budgets', description: 'Use a 3-letter currency and a valid amount.' })
        return
      }
      out[b.currency] = minor
    }
    void save({ goodwill_budget: out }, 'Goodwill budget saved')
  }

  if (loading) return <LoadingState label="Loading settings..." />

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Client trust" title="Settings" subtitle="How far BreachBack may act on your behalf." />
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

      {data ? (
        <>
          <Section title="Shadow mode" subtitle="Monitor and calculate without moving money or telling clients.">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${data.shadow_mode ? 'bg-gold-50 text-gold-600' : 'bg-slate-100 text-slate-500'}`}>
                  <EyeOff className="h-5 w-5" />
                </div>
                <div className="text-xs text-slate-600">
                  <p className="text-sm font-semibold text-slate-900">{data.shadow_mode ? 'On: watching only' : 'Off: live'}</p>
                  <ul className="mt-1 space-y-0.5">
                    <li>· Settlement to Stripe is blocked while on.</li>
                    <li>· Client alerts are recorded as suppressed, not sent.</li>
                    <li>· Incidents, credits and approvals still work, so you can compare with your own records.</li>
                  </ul>
                </div>
              </div>
              <button type="button" disabled={!isAdmin || saving} onClick={() => void save({ shadow_mode: !data.shadow_mode }, data.shadow_mode ? 'Shadow mode off: live' : 'Shadow mode on')}
                className={data.shadow_mode ? 'btn-primary' : 'btn-gold'}>
                {data.shadow_mode ? 'Go live' : 'Turn on shadow mode'}
              </button>
            </div>
          </Section>

          <Section title="Goodwill budget" subtitle="The most you can offer each month beyond the contract, per currency. Each offer still needs approval."
            actions={<button type="button" className="btn-secondary" disabled={!isAdmin} onClick={() => setBudgets([...budgets, { currency: '', amount: '' }])}><Plus className="h-3.5 w-3.5" /> Currency</button>}>
            <div className="space-y-2.5">
              {budgets.map((b, i) => (
                <div key={i} className="flex items-center gap-2.5">
                  <Gift className="h-4 w-4 text-gold-500" />
                  <input className="field max-w-24" placeholder="inr" value={b.currency} disabled={!isAdmin}
                    onChange={(e) => setBudgets(budgets.map((x, j) => j === i ? { ...x, currency: e.target.value.toLowerCase() } : x))} />
                  <input className="field max-w-48" placeholder="Monthly amount" value={b.amount} disabled={!isAdmin}
                    onChange={(e) => setBudgets(budgets.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))} />
                  <span className="text-xs text-slate-500">{b.currency && parseMajorToMinor(b.amount || '0', b.currency) !== null ? `${formatMinorCurrency(parseMajorToMinor(b.amount || '0', b.currency), b.currency)} a month` : ''}</span>
                  <button type="button" aria-label="Remove" disabled={!isAdmin} onClick={() => setBudgets(budgets.filter((_, j) => j !== i))} className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
            <button type="button" className="btn-primary mt-4" disabled={!isAdmin || saving} onClick={saveBudgets}>Save budget</button>
            {!isAdmin ? <p className="mt-2 text-xs text-slate-500">Only an admin can change settings.</p> : null}
          </Section>
        </>
      ) : null}
    </div>
  )
}
