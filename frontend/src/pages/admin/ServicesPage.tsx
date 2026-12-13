import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  Building2,
  ExternalLink,
  Plus,
  RefreshCw,
  Server,
  Users,
} from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type {
  CustomerOut,
  ServiceHealthOut,
  ServiceOut,
  SubscriptionOut,
} from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { formatDateTime, formatMinorCurrency } from '../../utils/format'

function getLastStatusChange(health?: ServiceHealthOut): string | null {
  if (!health) return null
  if (health.open_incidents.length > 0) {
    return health.open_incidents[0].started_at
  }
  const probes = health.recent_probes
  if (probes.length === 0) return null
  const currentOutcome = probes[0].outcome
  for (let i = 1; i < probes.length; i++) {
    if (probes[i].outcome !== currentOutcome) {
      return probes[i - 1].probed_at
    }
  }
  return probes[probes.length - 1].probed_at
}

export function ServicesPage() {
  const { isAdmin } = useAuth()
  const { pushToast } = useToast()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [services, setServices] = useState<ServiceOut[]>([])
  const [healthMap, setHealthMap] = useState<Record<string, ServiceHealthOut>>({})
  const [customers, setCustomers] = useState<CustomerOut[]>([])
  const [subscriptions, setSubscriptions] = useState<SubscriptionOut[]>([])
  const [probingServiceId, setProbingServiceId] = useState<string | null>(null)

  // Modals
  const [serviceModalOpen, setServiceModalOpen] = useState(false)
  const [svcName, setSvcName] = useState('')
  const [svcDesc, setSvcDesc] = useState('')
  const [svcComponents, setSvcComponents] = useState('')
  const [savingService, setSavingService] = useState(false)

  const [customerModalOpen, setCustomerModalOpen] = useState(false)
  const [custName, setCustName] = useState('')
  const [custEmail, setCustEmail] = useState('')
  const [custStripeId, setCustStripeId] = useState('')
  const [savingCustomer, setSavingCustomer] = useState(false)

  const [subModalOpen, setSubModalOpen] = useState(false)
  const [subCustomerId, setSubCustomerId] = useState('')
  const [subServiceId, setSubServiceId] = useState('')
  const [subComponentId, setSubComponentId] = useState('')
  const [subFeeMinor, setSubFeeMinor] = useState('500000')
  const [subCurrency, setSubCurrency] = useState('inr')
  const [subStartsOn, setSubStartsOn] = useState(() => {
    const d = new Date()
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
  })
  const [subStripeSubId, setSubStripeSubId] = useState('')
  const [savingSub, setSavingSub] = useState(false)

  const loadData = useCallback(async () => {
    setError(null)
    try {
      const [svcList, custList, subList] = await Promise.all([
        api.listServices(),
        api.listCustomers(),
        api.listSubscriptions(),
      ])
      const entries = await Promise.all(
        svcList.map(async (s) => {
          try {
            return [s.id, await api.getServiceHealth(s.id)] as const
          } catch {
            return null
          }
        }),
      )
      const map: Record<string, ServiceHealthOut> = {}
      for (const e of entries) {
        if (e) map[e[0]] = e[1]
      }
      setServices(svcList)
      setHealthMap(map)
      setCustomers(custList)
      setSubscriptions(subList)
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleProbeNow = async (serviceId: string, name: string) => {
    setProbingServiceId(serviceId)
    try {
      const res = await api.probeService(serviceId)
      if (res.length === 0) {
        pushToast({
          variant: 'info',
          title: `No active endpoints on ${name}`,
          description: 'Register an external health-check URL first.',
        })
      } else {
        const summary = res
          .map((r) => `${r.outcome}${r.status_code ? ` (${r.status_code})` : ''}${r.latency_ms ? ` ${r.latency_ms}ms` : ''}`)
          .join(', ')
        const anyFailure = res.some((r) => r.outcome !== 'success')
        pushToast({
          variant: anyFailure ? 'error' : 'success',
          title: `Probe completed for ${name}`,
          description: summary,
        })
      }
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Probe failed', description: describeApiError(err) })
    } finally {
      setProbingServiceId(null)
    }
  }

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingService(true)
    try {
      const components = svcComponents
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
      await api.createService({
        name: svcName.trim(),
        description: svcDesc.trim(),
        components,
      })
      pushToast({ variant: 'success', title: 'Service registered', description: svcName.trim() })
      setServiceModalOpen(false)
      setSvcName('')
      setSvcDesc('')
      setSvcComponents('')
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not register service', description: describeApiError(err) })
    } finally {
      setSavingService(false)
    }
  }

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingCustomer(true)
    try {
      await api.createCustomer({
        name: custName.trim(),
        email: custEmail.trim(),
        stripe_customer_id: custStripeId.trim() || null,
      })
      pushToast({ variant: 'success', title: 'Customer added', description: custName.trim() })
      setCustomerModalOpen(false)
      setCustName('')
      setCustEmail('')
      setCustStripeId('')
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not create customer', description: describeApiError(err) })
    } finally {
      setSavingCustomer(false)
    }
  }

  const handleCreateSubscription = async (e: React.FormEvent) => {
    e.preventDefault()
    const feeInt = Number.parseInt(subFeeMinor, 10)
    if (!Number.isFinite(feeInt) || feeInt < 0) {
      pushToast({ variant: 'error', title: 'Invalid fee', description: 'Monthly fee must be an integer >= 0.' })
      return
    }
    setSavingSub(true)
    try {
      await api.createSubscription({
        customer_id: subCustomerId,
        service_id: subServiceId,
        component_id: subComponentId || null,
        monthly_fee_minor: feeInt,
        currency: subCurrency.trim().toLowerCase(),
        starts_on: subStartsOn,
        stripe_subscription_id: subStripeSubId.trim() || null,
      })
      pushToast({ variant: 'success', title: 'Subscription mapped to service' })
      setSubModalOpen(false)
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not map subscription', description: describeApiError(err) })
    } finally {
      setSavingSub(false)
    }
  }

  const selectedSubService = services.find((s) => s.id === subServiceId)

  if (loading) return <LoadingState label="Loading services and endpoint health..." />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">External Services & Monitoring</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Register existing external SaaS endpoints for independent probing by the BreachBack worker
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {isAdmin ? (
            <button
              type="button"
              onClick={() => setServiceModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Register External Service
            </button>
          ) : null}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData()} /> : null}

      {services.length === 0 ? (
        <EmptyState
          title="No monitored services yet"
          description="Register an existing external SaaS service and attach its externally reachable health-check URL."
          action={
            isAdmin ? (
              <button
                type="button"
                onClick={() => setServiceModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" /> Register External Service
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {services.map((svc) => {
            const health = healthMap[svc.id]
            const endpoints = health?.endpoints ?? []
            const lastSuccessProbe = health?.recent_probes.find((p) => p.outcome === 'success')
            const lastStatusChange = getLastStatusChange(health)
            const svcSubs = subscriptions.filter((sub) => sub.service_id === svc.id)

            return (
              <div
                key={svc.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <Server className="h-4 w-4 shrink-0 text-indigo-600" />
                        <Link
                          to={`/admin/services/${svc.id}`}
                          className="truncate text-base font-semibold text-slate-900 hover:text-indigo-600"
                        >
                          {svc.name}
                        </Link>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{svc.description || 'No description provided'}</p>
                    </div>
                    <StatusBadge status={health?.status ?? 'unknown'} />
                  </div>

                  {/* Components & Subscriptions */}
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {svc.components.map((c) => (
                      <span
                        key={c.id}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                      >
                        {c.name}
                        {c.region ? ` (${c.region})` : ''}
                      </span>
                    ))}
                    <span className="rounded-md border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                      {svcSubs.length} customer subscription(s)
                    </span>
                  </div>

                  {/* Endpoints preview */}
                  <div className="mt-4 space-y-2">
                    {endpoints.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
                        No external health-check endpoints configured yet.
                      </div>
                    ) : (
                      endpoints.map((ep) => (
                        <div
                          key={ep.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-mono text-[11px] font-medium text-slate-800">
                              <span className="mr-1.5 font-semibold text-indigo-700">{ep.method}</span>
                              {ep.url}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Every {ep.interval_seconds}s • timeout {ep.timeout_ms}ms • expects HTTP {ep.expected_status}
                              {ep.has_headers ? ' • auth headers encrypted' : ''}
                            </p>
                          </div>
                          <StatusBadge status={ep.health} />
                        </div>
                      ))
                    )}
                  </div>

                  {/* Timestamps */}
                  <div className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500 sm:grid-cols-2">
                    <div>
                      <span className="font-medium text-slate-700">Last successful probe:</span>{' '}
                      {formatDateTime(lastSuccessProbe?.probed_at)}
                    </div>
                    <div>
                      <span className="font-medium text-slate-700">Last status change:</span>{' '}
                      {formatDateTime(lastStatusChange)}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <Link
                    to={`/admin/services/${svc.id}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    Configure endpoints & view probes <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                  {isAdmin && endpoints.length > 0 ? (
                    <button
                      type="button"
                      disabled={probingServiceId === svc.id}
                      onClick={() => void handleProbeNow(svc.id, svc.name)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Activity className="h-3.5 w-3.5 text-indigo-600" />
                      {probingServiceId === svc.id ? 'Probing...' : 'Test Probe Now'}
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Customer & Subscription Mapping Section */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Customer & Subscription Mappings</h2>
            <p className="text-xs text-slate-500">
              Links external monitored services to customer billing subscriptions and Stripe customer records
            </p>
          </div>
          {isAdmin ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCustomerModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Users className="h-3.5 w-3.5" />
                Add Customer
              </button>
              <button
                type="button"
                disabled={customers.length === 0 || services.length === 0}
                onClick={() => {
                  setSubCustomerId(customers[0]?.id ?? '')
                  setSubServiceId(services[0]?.id ?? '')
                  setSubComponentId('')
                  setSubModalOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Building2 className="h-3.5 w-3.5" />
                Map Subscription
              </button>
            </div>
          ) : null}
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Customer</th>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Monthly Fee</th>
                <th className="px-4 py-3">Effective Dates</th>
                <th className="px-4 py-3">Stripe References</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subscriptions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    No subscriptions mapped yet.
                  </td>
                </tr>
              ) : (
                subscriptions.map((sub) => {
                  const cust = customers.find((c) => c.id === sub.customer_id)
                  const svc = services.find((s) => s.id === sub.service_id)
                  const comp = svc?.components.find((c) => c.id === sub.component_id)
                  return (
                    <tr key={sub.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3 font-medium text-slate-900">
                        {cust?.name ?? sub.customer_id}
                        <p className="text-[11px] font-normal text-slate-500">{cust?.email ?? ''}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {svc?.name ?? sub.service_id}
                        {comp ? <span className="ml-1 text-slate-400">({comp.name})</span> : null}
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums text-slate-900">
                        {formatMinorCurrency(sub.monthly_fee_minor, sub.currency)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {sub.starts_on} → {sub.ends_on ?? 'ongoing'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                        {cust?.stripe_customer_id ? `cus: ${cust.stripe_customer_id}` : 'no stripe customer'}
                        {sub.stripe_subscription_id ? ` • sub: ${sub.stripe_subscription_id}` : ''}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Register Service Modal */}
      <Modal
        open={serviceModalOpen}
        title="Register External SaaS Service"
        subtitle="Provide metadata for an existing service hosted outside BreachBack."
        onClose={() => setServiceModalOpen(false)}
      >
        <form onSubmit={handleCreateService} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Service Name *</label>
            <input
              type="text"
              required
              maxLength={200}
              value={svcName}
              onChange={(e) => setSvcName(e.target.value)}
              placeholder="e.g., Core Payments Gateway"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Description</label>
            <textarea
              rows={2}
              value={svcDesc}
              onChange={(e) => setSvcDesc(e.target.value)}
              placeholder="External production API monitored for SLA compliance"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Components (comma-separated, optional)
            </label>
            <input
              type="text"
              value={svcComponents}
              onChange={(e) => setSvcComponents(e.target.value)}
              placeholder="e.g., api, webhooks, auth"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setServiceModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingService}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingService ? 'Creating...' : 'Create Service'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Customer Modal */}
      <Modal
        open={customerModalOpen}
        title="Add Customer"
        subtitle="Register a customer account and optional Stripe customer ID for credit settlement."
        onClose={() => setCustomerModalOpen(false)}
      >
        <form onSubmit={handleCreateCustomer} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Customer Name *</label>
            <input
              type="text"
              required
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              placeholder="Acme Corp"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Billing Email *</label>
            <input
              type="email"
              required
              value={custEmail}
              onChange={(e) => setCustEmail(e.target.value)}
              placeholder="billing@customer.example.com"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Stripe Customer ID (optional)</label>
            <input
              type="text"
              value={custStripeId}
              onChange={(e) => setCustStripeId(e.target.value)}
              placeholder="cus_..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCustomerModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingCustomer}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingCustomer ? 'Saving...' : 'Create Customer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Map Subscription Modal */}
      <Modal
        open={subModalOpen}
        title="Map Service Subscription to Customer"
        subtitle="Subscriptions bind a customer's monthly fee and currency to a monitored service."
        onClose={() => setSubModalOpen(false)}
      >
        <form onSubmit={handleCreateSubscription} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Customer *</label>
            <select
              required
              value={subCustomerId}
              onChange={(e) => setSubCustomerId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.email})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Service *</label>
              <select
                required
                value={subServiceId}
                onChange={(e) => {
                  setSubServiceId(e.target.value)
                  setSubComponentId('')
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Component (optional)</label>
              <select
                value={subComponentId}
                onChange={(e) => setSubComponentId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Whole service</option>
                {(selectedSubService?.components ?? []).map((comp) => (
                  <option key={comp.id} value={comp.id}>
                    {comp.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Monthly Fee (minor units) *</label>
              <input
                type="number"
                required
                min={0}
                value={subFeeMinor}
                onChange={(e) => setSubFeeMinor(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Currency (3-letter) *</label>
              <input
                type="text"
                required
                maxLength={3}
                pattern="[a-z]{3}"
                value={subCurrency}
                onChange={(e) => setSubCurrency(e.target.value.toLowerCase())}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Starts On *</label>
              <input
                type="date"
                required
                value={subStartsOn}
                onChange={(e) => setSubStartsOn(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Stripe Subscription ID (optional)
            </label>
            <input
              type="text"
              value={subStripeSubId}
              onChange={(e) => setSubStripeSubId(e.target.value)}
              placeholder="sub_..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSubModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSub}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingSub ? 'Mapping...' : 'Create Subscription'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
