import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  CreditCard,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  Webhook,
} from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type {
  BatchOut,
  CustomerOut,
  IntegrationOut,
  ReconcileOut,
  Role,
} from '../../api/types'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Modal } from '../../components/ui/Modal'
import { ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { formatDateTime, formatMinorCurrency, shortId } from '../../utils/format'

export function BillingPage() {
  const { isAdmin, isFinance } = useAuth()
  const { pushToast } = useToast()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [integrations, setIntegrations] = useState<IntegrationOut[]>([])
  const [batches, setBatches] = useState<BatchOut[]>([])
  const [customers, setCustomers] = useState<CustomerOut[]>([])

  // Connect Stripe modal
  const [stripeOpen, setStripeOpen] = useState(false)
  const [secretKey, setSecretKey] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')
  const [connecting, setConnecting] = useState(false)

  // Reconcile confirm
  const [reconcileConfirm, setReconcileConfirm] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [lastReconcile, setLastReconcile] = useState<ReconcileOut | null>(null)

  // Create user modal
  const [userOpen, setUserOpen] = useState(false)
  const [uEmail, setUEmail] = useState('')
  const [uPassword, setUPassword] = useState('')
  const [uRole, setURole] = useState<Role>('viewer')
  const [uCustomerId, setUCustomerId] = useState('')
  const [creatingUser, setCreatingUser] = useState(false)

  const loadData = useCallback(async () => {
    setError(null)
    try {
      const [intList, batchList, custList] = await Promise.all([
        api.listIntegrations(),
        api.listSettlements(),
        api.listCustomers(),
      ])
      setIntegrations(intList)
      setBatches(batchList)
      setCustomers(custList)
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleConnectStripe = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!secretKey.trim().startsWith('sk_test_') && !secretKey.trim().startsWith('rk_test_')) {
      pushToast({
        variant: 'error',
        title: 'Sandbox keys only',
        description: 'Only Stripe test keys (sk_test_... or rk_test_...) are accepted.',
      })
      return
    }
    setConnecting(true)
    try {
      await api.connectStripe({
        secret_key: secretKey.trim(),
        webhook_secret: webhookSecret.trim() || null,
      })
      pushToast({ variant: 'success', title: 'Stripe Sandbox connected' })
      setStripeOpen(false)
      setSecretKey('')
      setWebhookSecret('')
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Stripe connection rejected', description: describeApiError(err) })
    } finally {
      setConnecting(false)
    }
  }

  const handleReconcile = async () => {
    setReconciling(true)
    try {
      const result = await api.reconcileCredits()
      setLastReconcile(result)
      pushToast({
        variant: 'success',
        title: 'Reconciliation completed',
        description: `Retried: ${result.retried}, Voided: ${result.voided}, Updated: ${result.updated}, Errors: ${result.errors}`,
      })
      setReconcileConfirm(false)
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Reconciliation failed', description: describeApiError(err) })
    } finally {
      setReconciling(false)
    }
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreatingUser(true)
    try {
      await api.createUser({
        email: uEmail.trim(),
        password: uPassword,
        role: uRole,
        customer_id: uRole === 'customer' ? uCustomerId : null,
      })
      pushToast({ variant: 'success', title: 'User account created', description: uEmail.trim() })
      setUserOpen(false)
      setUEmail('')
      setUPassword('')
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not create user', description: describeApiError(err) })
    } finally {
      setCreatingUser(false)
    }
  }

  const stripe = integrations.find((i) => i.kind === 'stripe')
  const metronome = integrations.find((i) => i.kind === 'metronome')
  const customerName = (id: string) => customers.find((c) => c.id === id)?.name ?? shortId(id)

  if (loading) return <LoadingState label="Loading billing integrations..." />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Billing & Integrations</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Stripe Sandbox connection, invoice adjustments, webhook readiness, and settlement reconciliation
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          {isAdmin ? (
            <button
              type="button"
              onClick={() => {
                setUCustomerId(customers[0]?.id ?? '')
                setUserOpen(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <UserPlus className="h-3.5 w-3.5" /> Provision User
            </button>
          ) : null}
          {isFinance ? (
            <button
              type="button"
              disabled={!stripe}
              onClick={() => setReconcileConfirm(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Reconcile with Stripe
            </button>
          ) : null}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData()} /> : null}

      {/* Integration Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Stripe */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Stripe Sandbox Billing</h2>
                <p className="text-xs text-slate-500">Applies aggregated invoice items & credit notes</p>
              </div>
            </div>
            {stripe ? (
              <StatusBadge status="healthy" label="Connected" />
            ) : (
              <StatusBadge status="unknown" label="Not connected" />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div>
              <span className="block text-[11px] font-medium text-slate-500">Account ID</span>
              <span className="font-mono font-semibold text-slate-800">{stripe?.account_id ?? 'Default test account'}</span>
            </div>
            <div>
              <span className="block text-[11px] font-medium text-slate-500">Webhook Verification</span>
              <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                <Webhook className="h-3.5 w-3.5 text-slate-500" />
                {stripe?.webhook_configured ? 'Secret stored' : 'Server env / unconfigured'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>Webhook endpoint: <code className="rounded bg-slate-100 px-1.5 py-0.5">POST /api/webhooks/stripe</code></span>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setStripeOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {stripe ? 'Rotate Sandbox Keys' : 'Connect Stripe Sandbox'}
              </button>
            ) : null}
          </div>
        </section>

        {/* Reconciliation Status */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Webhook & Reconciliation State</h2>
              <p className="text-xs text-slate-500">
                Retries processing batches and detects voided/removed Stripe adjustments
              </p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          </div>

          {lastReconcile ? (
            <div className="grid grid-cols-4 gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-center text-xs">
              <div>
                <p className="text-[11px] text-emerald-700">Retried</p>
                <p className="text-base font-bold tabular-nums text-emerald-950">{lastReconcile.retried}</p>
              </div>
              <div>
                <p className="text-[11px] text-emerald-700">Voided</p>
                <p className="text-base font-bold tabular-nums text-emerald-950">{lastReconcile.voided}</p>
              </div>
              <div>
                <p className="text-[11px] text-emerald-700">Updated</p>
                <p className="text-base font-bold tabular-nums text-emerald-950">{lastReconcile.updated}</p>
              </div>
              <div>
                <p className="text-[11px] text-emerald-700">Errors</p>
                <p className="text-base font-bold tabular-nums text-emerald-950">{lastReconcile.errors}</p>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              {batches.filter((b) => b.status === 'processing').length} batch(es) currently processing •{' '}
              {batches.filter((b) => b.status === 'failed' || b.status === 'voided').length} failed/voided batch(es).
            </div>
          )}

          <p className="text-[11px] text-slate-500">
            Live Stripe keys (<code className="font-mono">sk_live_</code>) are rejected by the backend; cash refunds are not automated.
          </p>
        </section>

        {/* Metronome rendered strictly only if confirmed enabled in GET /api/integrations */}
        {metronome ? (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Metronome Metering</h2>
                <p className="text-xs text-slate-500">Account: {metronome.account_id ?? 'Configured'}</p>
              </div>
              <StatusBadge status="healthy" label="Enabled" />
            </div>
          </section>
        ) : null}
      </div>

      {/* Invoice Adjustment Records */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Stripe Invoice Adjustments & Settlement Batches</h2>
          <p className="text-xs text-slate-500">All credit_note and invoice_item adjustments issued to Stripe</p>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Customer</th>
                <th className="px-4 py-3">Mechanism</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Attempts</th>
                <th className="px-4 py-3">Stripe Invoice / Object</th>
                <th className="px-4 py-3">Timestamp / Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                    No Stripe invoice adjustments recorded yet.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3 font-medium text-slate-900">{customerName(b.customer_id)}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700">{b.mechanism}</td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-slate-900">
                      {formatMinorCurrency(b.amount_minor, b.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">{b.attempts}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                      <div>inv: {b.stripe_invoice_id ?? 'next invoice'}</div>
                      <div>obj: {b.stripe_object_id ?? '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {b.error ? (
                        <span className="inline-flex items-center gap-1 text-rose-700">
                          <ShieldAlert className="h-3.5 w-3.5" /> {b.error}
                        </span>
                      ) : (
                        formatDateTime(b.applied_at ?? b.created_at)
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Connect Stripe Modal */}
      <Modal
        open={stripeOpen}
        title="Connect Stripe Sandbox"
        subtitle="Only test keys (sk_test_... / rk_test_...) are accepted. Keys are encrypted at rest."
        onClose={() => setStripeOpen(false)}
      >
        <form onSubmit={handleConnectStripe} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Stripe Test Secret Key *</label>
            <input
              type="password"
              required
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
              placeholder="sk_test_..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Webhook Signing Secret (optional)</label>
            <input
              type="password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="whsec_..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStripeOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={connecting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {connecting ? 'Validating...' : 'Connect Stripe'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Provision User Modal */}
      <Modal
        open={userOpen}
        title="Provision User Account"
        subtitle="Create staff or customer portal login credentials."
        onClose={() => setUserOpen(false)}
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Email *</label>
            <input
              type="email"
              required
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Password (min 10 chars) *</label>
            <input
              type="password"
              required
              minLength={10}
              value={uPassword}
              onChange={(e) => setUPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Role *</label>
              <select
                value={uRole}
                onChange={(e) => setURole(e.target.value as Role)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="viewer">viewer</option>
                <option value="finance">finance</option>
                <option value="admin">admin</option>
                <option value="customer">customer</option>
              </select>
            </div>
            {uRole === 'customer' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700">Customer *</label>
                <select
                  required
                  value={uCustomerId}
                  onChange={(e) => setUCustomerId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUserOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingUser}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {creatingUser ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={reconcileConfirm}
        title="Reconcile Settlements with Stripe?"
        description="Checks processing batches and verifies whether applied credit notes or invoice items remain active in Stripe."
        confirmLabel="Run Reconciliation"
        busy={reconciling}
        onClose={() => setReconcileConfirm(false)}
        onConfirm={handleReconcile}
      />
    </div>
  )
}
