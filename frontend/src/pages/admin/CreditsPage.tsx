import { useCallback, useEffect, useState } from 'react'
import {
  Calculator,
  CheckCircle2,
  Eye,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type {
  BatchOut,
  CreditDetail,
  CreditOut,
  CreditStatus,
  CustomerOut,
  EvaluationOut,
  ServiceOut,
} from '../../api/types'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Modal } from '../../components/ui/Modal'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { env } from '../../config/env'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import {
  formatDateTime,
  formatDurationSeconds,
  formatMinorCurrency,
  formatMonthLabel,
  shortId,
} from '../../utils/format'

type TabGroup = 'all' | 'pending_approval' | 'approved' | 'applied' | 'rejected' | 'failed_other'

export function CreditsPage() {
  const { isAdmin, isFinance } = useAuth()
  const { pushToast } = useToast()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [credits, setCredits] = useState<CreditOut[]>([])
  const [batches, setBatches] = useState<BatchOut[]>([])
  const [customers, setCustomers] = useState<CustomerOut[]>([])
  const [services, setServices] = useState<ServiceOut[]>([])

  // Filters
  const [tab, setTab] = useState<TabGroup>('all')
  const [customerFilter, setCustomerFilter] = useState('')
  const [serviceFilter, setServiceFilter] = useState('')
  const [currencyFilter, setCurrencyFilter] = useState('')
  const [periodFilter, setPeriodFilter] = useState('')

  // Detail modal
  const [detailLoading, setDetailLoading] = useState(false)
  const [selectedDetail, setSelectedDetail] = useState<CreditDetail | null>(null)

  // Confirm actions
  const [creditAction, setCreditAction] = useState<{
    type: 'approve' | 'reject' | 'claim' | 'reverse'
    credit: CreditOut
  } | null>(null)
  const [actionBusy, setActionBusy] = useState(false)

  // Settle modal
  const [settleOpen, setSettleOpen] = useState(false)
  const [settling, setSettling] = useState(false)

  // Run monthly evaluation modal
  const [evalOpen, setEvalOpen] = useState(false)
  const [evalYear, setEvalYear] = useState(() => String(new Date().getUTCFullYear()))
  const [evalMonth, setEvalMonth] = useState(() => String(new Date().getUTCMonth() + 1))
  const [evalRunning, setEvalRunning] = useState(false)
  const [evalResults, setEvalResults] = useState<EvaluationOut[] | null>(null)

  const loadData = useCallback(async () => {
    setError(null)
    try {
      const [cList, bList, custList, svcList] = await Promise.all([
        api.listCredits({ limit: 200 }),
        api.listSettlements(),
        api.listCustomers(),
        api.listServices(),
      ])
      setCredits(cList)
      setBatches(bList)
      setCustomers(custList)
      setServices(svcList)
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const openDetail = async (creditId: string) => {
    setDetailLoading(true)
    try {
      const detail = await api.getCredit(creditId)
      setSelectedDetail(detail)
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not load credit detail', description: describeApiError(err) })
    } finally {
      setDetailLoading(false)
    }
  }

  const handleCreditAction = async (note: string) => {
    if (!creditAction) return
    setActionBusy(true)
    try {
      const { type, credit } = creditAction
      if (type === 'approve') await api.approveCredit(credit.id, note)
      else if (type === 'reject') await api.rejectCredit(credit.id, note)
      else if (type === 'claim') await api.claimCredit(credit.id)
      else await api.reverseCredit(credit.id, note)
      pushToast({ variant: 'success', title: `Credit ${type} completed` })
      setCreditAction(null)
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Credit action failed', description: describeApiError(err) })
    } finally {
      setActionBusy(false)
    }
  }

  const handleSettle = async () => {
    setSettling(true)
    try {
      const res = await api.settleCredits(customerFilter || null)
      const appliedCount = res.batches.filter((b) => b.status === 'applied').length
      const skippedMsg =
        res.skipped.length > 0
          ? ` Skipped: ${res.skipped.map((s) => s.reason).join(', ')}`
          : ''
      pushToast({
        variant: res.batches.length > 0 ? 'success' : 'info',
        title: `Settlement processed: ${res.batches.length} batch(es) (${appliedCount} applied)`,
        description: skippedMsg || undefined,
      })
      setSettleOpen(false)
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Settlement failed', description: describeApiError(err) })
    } finally {
      setSettling(false)
    }
  }

  const handleRunEvaluation = async (e: React.FormEvent) => {
    e.preventDefault()
    setEvalRunning(true)
    try {
      const results = await api.runEvaluations(Number.parseInt(evalYear, 10), Number.parseInt(evalMonth, 10))
      setEvalResults(results)
      pushToast({
        variant: 'success',
        title: `Period evaluation completed (${results.length} subscription(s))`,
      })
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Evaluation failed', description: describeApiError(err) })
    } finally {
      setEvalRunning(false)
    }
  }

  const uniqueCurrencies = Array.from(new Set(credits.map((c) => c.currency.toLowerCase())))
  const uniquePeriods = Array.from(new Set(credits.map((c) => c.period_start.slice(0, 7)))).sort().reverse()

  const matchesTab = (status: CreditStatus): boolean => {
    if (tab === 'all') return true
    if (tab === 'failed_other') {
      return status === 'settlement_failed' || status === 'expired' || status === 'superseded'
    }
    return status === tab
  }

  const filteredCredits = credits.filter((c) => {
    if (!matchesTab(c.status)) return false
    if (customerFilter && c.customer_id !== customerFilter) return false
    if (serviceFilter && c.service_id !== serviceFilter) return false
    if (currencyFilter && c.currency.toLowerCase() !== currencyFilter) return false
    if (periodFilter && !c.period_start.startsWith(periodFilter)) return false
    return true
  })

  const customerName = (id: string) => customers.find((c) => c.id === id)?.name ?? shortId(id)
  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? shortId(id)
  const approvedReadyCount = credits.filter((c) => c.status === 'approved' || c.status === 'settlement_failed').length

  if (loading) return <LoadingState label="Loading credit ledger and settlements..." />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Credits & Settlement Batches</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Authoritative SLA ledger entries, approvals, and aggregated Stripe invoice settlement batches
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
          {isFinance ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setEvalResults(null)
                  setEvalOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Calculator className="h-3.5 w-3.5" /> Run Period Evaluation
              </button>
              <button
                type="button"
                disabled={approvedReadyCount === 0}
                onClick={() => setSettleOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Settle Approved Credits ({approvedReadyCount})
              </button>
            </>
          ) : null}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData()} /> : null}

      {/* State Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {(
          [
            ['all', `All (${credits.length})`],
            ['pending_approval', `Pending Approval (${credits.filter((c) => c.status === 'pending_approval').length})`],
            ['approved', `Approved (${credits.filter((c) => c.status === 'approved').length})`],
            ['applied', `Applied (${credits.filter((c) => c.status === 'applied').length})`],
            ['rejected', `Rejected (${credits.filter((c) => c.status === 'rejected').length})`],
            [
              'failed_other',
              `Failed / Expired / Superseded (${
                credits.filter((c) => ['settlement_failed', 'expired', 'superseded'].includes(c.status)).length
              })`,
            ],
          ] as Array<[TabGroup, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === key
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:grid-cols-4">
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Customer</label>
          <select
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All customers</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Service</label>
          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All services</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Currency</label>
          <select
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All currencies</option>
            {uniqueCurrencies.map((cur) => (
              <option key={cur} value={cur}>
                {cur.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Period</label>
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="">All periods</option>
            {uniquePeriods.map((p) => (
              <option key={p} value={p}>
                {formatMonthLabel(`${p}-01`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Credit Ledger Table */}
      {filteredCredits.length === 0 ? (
        <EmptyState
          title="No credit ledger entries match filters"
          description="Credits are generated automatically when eligible outages resolve or when period evaluations run."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Customer / Service</th>
                  <th className="px-4 py-3">Period</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCredits.map((c) => {
                  const needsAdmin = Math.abs(c.amount_minor) > env.highValueMinor && !isAdmin
                  const waitingClaim = c.claim_required && !c.claimed_at && c.status === 'pending_approval'
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{customerName(c.customer_id)}</p>
                        <p className="text-[11px] text-slate-500">{serviceName(c.service_id)}</p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">{formatMonthLabel(c.period_start)}</td>
                      <td className="px-4 py-3.5 capitalize text-slate-600">{c.entry_type}</td>
                      <td
                        className={`px-4 py-3.5 font-semibold tabular-nums ${
                          c.amount_minor < 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatMinorCurrency(c.amount_minor, c.currency)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={c.status} />
                        {waitingClaim ? (
                          <p className="mt-1 text-[10px] font-medium text-amber-700">Customer claim required</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-slate-500">{formatDateTime(c.created_at)}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openDetail(c.id)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3 w-3" /> Explain
                          </button>

                          {isFinance && waitingClaim ? (
                            <button
                              type="button"
                              onClick={() => setCreditAction({ type: 'claim', credit: c })}
                              className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              Record Claim
                            </button>
                          ) : null}

                          {isFinance && c.status === 'pending_approval' ? (
                            <>
                              <button
                                type="button"
                                disabled={needsAdmin}
                                title={needsAdmin ? 'Amount exceeds finance limit; admin required' : undefined}
                                onClick={() => setCreditAction({ type: 'reject', credit: c })}
                                className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                              >
                                <XCircle className="h-3 w-3" /> Reject
                              </button>
                              <button
                                type="button"
                                disabled={needsAdmin || waitingClaim}
                                title={
                                  needsAdmin
                                    ? 'Amount exceeds finance limit; admin required'
                                    : waitingClaim
                                      ? 'Record customer claim first'
                                      : undefined
                                }
                                onClick={() => setCreditAction({ type: 'approve', credit: c })}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Approve
                              </button>
                            </>
                          ) : null}

                          {isFinance &&
                          (c.status === 'approved' || c.status === 'applied') &&
                          c.entry_type !== 'reversal' &&
                          !(c.status === 'approved' && c.batch_id) ? (
                            <button
                              type="button"
                              onClick={() => setCreditAction({ type: 'reverse', credit: c })}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <RotateCcw className="h-3 w-3" /> Reverse
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Aggregated Settlement Batches */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Aggregated Settlement Batches</h2>
          <p className="text-xs text-slate-500">
            Multiple approved microcredits per customer & currency combine into a single Stripe adjustment batch
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Batch ID</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Mechanism</th>
                <th className="px-4 py-3">Total Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Stripe Invoice / Object</th>
                <th className="px-4 py-3">Applied / Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                    No settlement batches created yet.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3 font-mono text-[11px] text-slate-600">{shortId(b.id)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{customerName(b.customer_id)}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700">{b.mechanism}</td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-slate-900">
                      {formatMinorCurrency(b.amount_minor, b.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                      <div>inv: {b.stripe_invoice_id ?? 'carried forward'}</div>
                      <div>obj: {b.stripe_object_id ?? '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {b.error ? (
                        <span className="text-rose-700">{b.error}</span>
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

      {/* Credit Calculation Explanation Modal */}
      <Modal
        open={detailLoading || Boolean(selectedDetail)}
        title="Credit Calculation & Evidence"
        onClose={() => setSelectedDetail(null)}
        maxWidth="max-w-2xl"
      >
        {detailLoading && !selectedDetail ? (
          <LoadingState label="Loading snapshot..." />
        ) : selectedDetail ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div>
                <p className="font-semibold text-slate-900">
                  {formatMinorCurrency(selectedDetail.amount_minor, selectedDetail.currency)} ({selectedDetail.entry_type})
                </p>
                <p className="text-slate-500">
                  {customerName(selectedDetail.customer_id)} • {serviceName(selectedDetail.service_id)} •{' '}
                  {formatMonthLabel(selectedDetail.period_start)}
                </p>
              </div>
              <StatusBadge status={selectedDetail.status} />
            </div>

            {selectedDetail.snapshot.calculation ? (
              <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">Deterministic SLA Breakdown</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <span className="block text-[11px] text-slate-500">Availability</span>
                    <span className="font-semibold tabular-nums">
                      {selectedDetail.snapshot.calculation.availability_percent ?? '—'}%
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500">Uptime Target</span>
                    <span className="font-semibold tabular-nums">
                      {selectedDetail.snapshot.calculation.uptime_commitment ?? '—'}%
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500">Eligible Downtime</span>
                    <span className="font-semibold tabular-nums">
                      {formatDurationSeconds(selectedDetail.snapshot.calculation.eligible_downtime_seconds)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500">Monthly Fee Basis</span>
                    <span className="font-semibold tabular-nums">
                      {formatMinorCurrency(
                        selectedDetail.snapshot.calculation.monthly_fee_minor,
                        selectedDetail.currency,
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500">Caps Applied</span>
                    <span className="font-medium">
                      {selectedDetail.snapshot.calculation.caps_applied?.length
                        ? selectedDetail.snapshot.calculation.caps_applied.join(', ')
                        : 'None'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500">Previously Recorded / Delta</span>
                    <span className="font-semibold tabular-nums">
                      {selectedDetail.snapshot.previously_recorded_minor ?? 0} /{' '}
                      {selectedDetail.snapshot.delta_minor ?? selectedDetail.amount_minor}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}

            {selectedDetail.stripe_invoice_id || selectedDetail.stripe_object_id ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
                Stripe Invoice: <span className="font-mono">{selectedDetail.stripe_invoice_id ?? 'carried forward'}</span>{' '}
                • Stripe Object: <span className="font-mono">{selectedDetail.stripe_object_id ?? '—'}</span>
              </div>
            ) : null}

            <div>
              <h3 className="mb-1.5 font-semibold text-slate-900">Raw Immutable Snapshot</h3>
              <pre className="max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                {JSON.stringify(selectedDetail.snapshot, null, 2)}
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Credit Approve / Reject / Claim / Reverse Dialog */}
      <ConfirmDialog
        open={Boolean(creditAction)}
        title={
          creditAction?.type === 'approve'
            ? 'Approve Credit Entry'
            : creditAction?.type === 'reject'
              ? 'Reject Credit Entry'
              : creditAction?.type === 'claim'
                ? 'Record Customer SLA Claim'
                : 'Reverse Credit Entry'
        }
        description={
          creditAction
            ? `${customerName(creditAction.credit.customer_id)} — ${formatMinorCurrency(
                creditAction.credit.amount_minor,
                creditAction.credit.currency,
              )} (${formatMonthLabel(creditAction.credit.period_start)})`
            : ''
        }
        confirmLabel={
          creditAction?.type === 'approve'
            ? 'Approve Credit'
            : creditAction?.type === 'reject'
              ? 'Reject Credit'
              : creditAction?.type === 'claim'
                ? 'Record Claim'
                : 'Create Reversal'
        }
        variant={creditAction?.type === 'reject' || creditAction?.type === 'reverse' ? 'danger' : 'primary'}
        showNote={creditAction?.type !== 'claim'}
        noteRequired={creditAction?.type === 'reject' || creditAction?.type === 'reverse'}
        busy={actionBusy}
        onClose={() => setCreditAction(null)}
        onConfirm={handleCreditAction}
      />

      {/* Settle Confirm Dialog */}
      <ConfirmDialog
        open={settleOpen}
        title="Aggregate & Settle Approved Credits in Stripe?"
        description={
          customerFilter
            ? `Aggregates all approved credits for ${customerName(customerFilter)} by currency/subscription and applies them to Stripe Sandbox.`
            : 'Aggregates all approved credits across customers by currency/subscription and creates Stripe credit notes or invoice items.'
        }
        confirmLabel="Execute Settlement"
        busy={settling}
        onClose={() => setSettleOpen(false)}
        onConfirm={handleSettle}
      />

      {/* Period Evaluation Modal */}
      <Modal
        open={evalOpen}
        title="Run Monthly SLA Period Evaluation"
        subtitle="Evaluates closed calendar months for threshold and per-minute SLA rules."
        onClose={() => setEvalOpen(false)}
      >
        <form onSubmit={handleRunEvaluation} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Year</label>
              <input
                type="number"
                min={2000}
                max={2100}
                required
                value={evalYear}
                onChange={(e) => setEvalYear(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Month (1–12)</label>
              <input
                type="number"
                min={1}
                max={12}
                required
                value={evalMonth}
                onChange={(e) => setEvalMonth(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          {evalResults ? (
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              {evalResults.map((r, i) => (
                <div key={i} className="flex items-center justify-between border-b border-slate-200 pb-1.5 last:border-0">
                  <span className="font-mono text-[11px]">{shortId(r.subscription_id)}</span>
                  <StatusBadge status={r.status} />
                  <span className="tabular-nums font-semibold">
                    {r.amount_minor !== null ? `${r.amount_minor} minor` : r.error ?? '—'}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEvalOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={evalRunning}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {evalRunning ? 'Evaluating...' : 'Run Evaluation'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
