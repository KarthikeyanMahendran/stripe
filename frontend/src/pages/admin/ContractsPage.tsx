import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  FileUp,
  Plus,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type {
  ContractOut,
  CustomerOut,
  ExtractionOut,
  RuleOut,
  RuleVersionOut,
  ServiceOut,
} from '../../api/types'
import { SlaRuleFormModal, type RuleModalPreset } from '../../components/sla/SlaRuleFormModal'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Modal } from '../../components/ui/Modal'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../contexts/AuthContext'
import { useToast } from '../../contexts/ToastContext'
import { formatDateTime, formatMinorCurrency } from '../../utils/format'

function summarizeRuleType(terms: RuleVersionOut['terms']): string {
  const hasT = Boolean(terms.threshold?.tiers?.length)
  const hasPm = Boolean(terms.per_minute)
  if (hasT && hasPm) return `Combined (${terms.combination ?? 'greater_of'})`
  if (hasT) return 'Monthly Threshold'
  if (hasPm) return 'Per-Minute'
  return 'Custom'
}

export function ContractsPage() {
  const { isAdmin } = useAuth()
  const { pushToast } = useToast()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [contracts, setContracts] = useState<ContractOut[]>([])
  const [rules, setRules] = useState<RuleOut[]>([])
  const [services, setServices] = useState<ServiceOut[]>([])
  const [customers, setCustomers] = useState<CustomerOut[]>([])

  // Extraction state
  const [selectedContract, setSelectedContract] = useState<ContractOut | null>(null)
  const [extraction, setExtraction] = useState<ExtractionOut | null>(null)
  const [extractingId, setExtractingId] = useState<string | null>(null)

  // Upload contract modal
  const [uploadOpen, setUploadOpen] = useState(false)
  const [cTitle, setCTitle] = useState('')
  const [cServiceId, setCServiceId] = useState('')
  const [cCustomerId, setCCustomerId] = useState('')
  const [cAmendmentOf, setCAmendmentOf] = useState('')
  const [cFile, setCFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)

  // SLA rule modal
  const [ruleModalOpen, setRuleModalOpen] = useState(false)
  const [rulePreset, setRulePreset] = useState<RuleModalPreset | null>(null)

  // Approve / reject confirm modal
  const [decisionTarget, setDecisionTarget] = useState<{
    rule: RuleOut
    version: RuleVersionOut
    decision: 'approve' | 'reject'
  } | null>(null)
  const [deciding, setDeciding] = useState(false)

  const loadData = useCallback(async () => {
    setError(null)
    try {
      const [cList, rList, sList, custList] = await Promise.all([
        api.listContracts(),
        api.listSlaRules(),
        api.listServices(),
        api.listCustomers(),
      ])
      setContracts(cList)
      setRules(rList)
      setServices(sList)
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

  const handleUploadContract = async (e: React.FormEvent) => {
    e.preventDefault()
    setUploading(true)
    try {
      const created = await api.uploadContract({
        title: cTitle.trim(),
        serviceId: cServiceId,
        customerId: cCustomerId || null,
        contractId: cAmendmentOf || null,
        file: cFile,
      })
      pushToast({ variant: 'success', title: 'Contract version uploaded', description: created.title })
      setUploadOpen(false)
      setCTitle('')
      setCFile(null)
      setCAmendmentOf('')
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Upload failed', description: describeApiError(err) })
    } finally {
      setUploading(false)
    }
  }

  const handleViewExtraction = async (contract: ContractOut) => {
    setSelectedContract(contract)
    try {
      const ext = await api.getExtraction(contract.id)
      setExtraction(ext)
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not load extraction', description: describeApiError(err) })
    }
  }

  const handleRunExtraction = async (contract: ContractOut) => {
    setExtractingId(contract.id)
    setSelectedContract(contract)
    try {
      const ext = await api.extractContract(contract.id)
      setExtraction(ext)
      pushToast({ variant: 'success', title: 'SLA extraction completed', description: 'Review proposed terms below.' })
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Extraction failed', description: describeApiError(err) })
    } finally {
      setExtractingId(null)
    }
  }

  const handlePrefillFromExtraction = () => {
    if (!selectedContract || !extraction?.extraction) return
    setRulePreset({
      mode: 'create_rule',
      serviceId: selectedContract.service_id,
      customerId: selectedContract.customer_id,
      contractVersionId: extraction.contract_version_id,
      effectiveDate: extraction.extraction.effective_date,
      initialTerms: extraction.extraction.proposed_terms,
      suggestedName: `${selectedContract.title} SLA`,
    })
    setRuleModalOpen(true)
  }

  const handleRuleDecision = async (note: string) => {
    if (!decisionTarget) return
    setDeciding(true)
    try {
      await api.decideSlaRule(decisionTarget.rule.id, {
        decision: decisionTarget.decision,
        version_id: decisionTarget.version.id,
        note,
      })
      pushToast({
        variant: 'success',
        title: `Rule v${decisionTarget.version.version} ${decisionTarget.decision === 'approve' ? 'approved' : 'rejected'}`,
      })
      setDecisionTarget(null)
      await loadData()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Decision failed', description: describeApiError(err) })
    } finally {
      setDeciding(false)
    }
  }

  const serviceName = (id: string) => services.find((s) => s.id === id)?.name ?? id.slice(0, 8)
  const customerName = (id: string | null) =>
    id ? (customers.find((c) => c.id === id)?.name ?? id.slice(0, 8)) : 'All customers (Standard)'

  if (loading) return <LoadingState label="Loading contracts and SLA rules..." />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Contracts & SLA Rules</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Upload PDF/DOCX/TXT agreements for backend extraction, review ambiguities, and approve versioned SLA rules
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
            <>
              <button
                type="button"
                disabled={services.length === 0}
                onClick={() => {
                  setCServiceId(services[0]?.id ?? '')
                  setCCustomerId('')
                  setCAmendmentOf('')
                  setUploadOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <FileUp className="h-3.5 w-3.5" /> Upload Contract
              </button>
              <button
                type="button"
                disabled={services.length === 0}
                onClick={() => {
                  setRulePreset({ mode: 'create_rule', serviceId: services[0]?.id })
                  setRuleModalOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Manual SLA Rule
              </button>
            </>
          ) : null}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData()} /> : null}

      {/* Uploaded Contracts */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Uploaded Contracts & Extraction Proposals</h2>
          <p className="text-xs text-slate-500">
            Extraction proposes SLA terms from backend AI parsing; human review and approval are always required
          </p>
        </div>

        {contracts.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No contracts uploaded yet"
              description="Upload a PDF, DOCX, or TXT SLA document to extract terms with clause citations, or create a rule manually."
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {contracts.map((contract) => {
              const latest = contract.versions[contract.versions.length - 1]
              return (
                <div key={contract.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <FileText className="h-4 w-4 text-indigo-600" />
                      <span className="text-sm font-semibold text-slate-900">{contract.title}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        v{latest?.version ?? 1}
                      </span>
                      {latest ? <StatusBadge status={latest.extraction_status} /> : null}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Service: <strong>{serviceName(contract.service_id)}</strong> • Customer:{' '}
                      {customerName(contract.customer_id)} • File: {latest?.filename ?? 'Manual (no file)'} • Uploaded{' '}
                      {formatDateTime(latest?.created_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {latest?.extraction_status === 'completed' ? (
                      <button
                        type="button"
                        onClick={() => void handleViewExtraction(contract)}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        Review Extraction
                      </button>
                    ) : null}
                    {isAdmin && latest?.filename ? (
                      <button
                        type="button"
                        disabled={extractingId === contract.id}
                        onClick={() => void handleRunExtraction(contract)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                        {extractingId === contract.id ? 'Extracting...' : 'Extract SLA Terms'}
                      </button>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Extraction Review Panel */}
      {selectedContract && extraction ? (
        <section className="rounded-xl border border-indigo-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                Extraction Proposal
              </span>
              <h2 className="text-base font-bold text-slate-900">{selectedContract.title}</h2>
              {extraction.extraction?.model ? (
                <p className="text-xs text-slate-500">Model: {extraction.extraction.model}</p>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && extraction.extraction ? (
                <button
                  type="button"
                  onClick={handlePrefillFromExtraction}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Create Draft Rule from Proposal
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setSelectedContract(null)
                  setExtraction(null)
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>

          {!extraction.extraction ? (
            <p className="text-xs text-slate-500">No extraction data available yet (status: {extraction.status}).</p>
          ) : (
            <div className="space-y-4">
              {/* Missing / Ambiguous / Problems warnings */}
              {(extraction.extraction.missing.length > 0 ||
                extraction.extraction.ambiguities.length > 0 ||
                extraction.extraction.problems.length > 0) ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      Missing Fields ({extraction.extraction.missing.length})
                    </p>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                      {extraction.extraction.missing.length === 0 ? (
                        <li>None</li>
                      ) : (
                        extraction.extraction.missing.map((m, i) => <li key={i}>{m}</li>)
                      )}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      Ambiguities ({extraction.extraction.ambiguities.length})
                    </p>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                      {extraction.extraction.ambiguities.length === 0 ? (
                        <li>None</li>
                      ) : (
                        extraction.extraction.ambiguities.map((a, i) => <li key={i}>{a}</li>)
                      )}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <XCircle className="h-3.5 w-3.5 text-rose-600" />
                      Validation Problems ({extraction.extraction.problems.length})
                    </p>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                      {extraction.extraction.problems.length === 0 ? (
                        <li>None</li>
                      ) : (
                        extraction.extraction.problems.map((p, i) => <li key={i}>{p}</li>)
                      )}
                    </ul>
                  </div>
                </div>
              ) : null}

              {/* Extracted Clause Evidence Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Field</th>
                      <th className="px-4 py-2.5">Proposed Value</th>
                      <th className="px-4 py-2.5">Clause / Page</th>
                      <th className="px-4 py-2.5">Confidence</th>
                      <th className="px-4 py-2.5">Supporting Quote</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {extraction.extraction.fields.map((f, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{f.name}</td>
                        <td className="max-w-xs break-all px-4 py-2.5 font-mono text-[11px] text-slate-700">
                          {f.value_json}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {f.clause}
                          {f.page ? ` (p. ${f.page})` : ''}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge
                            status={f.confidence}
                            tone={
                              f.confidence === 'high'
                                ? 'emerald'
                                : f.confidence === 'medium'
                                  ? 'amber'
                                  : 'rose'
                            }
                          />
                        </td>
                        <td className="max-w-md px-4 py-2.5 italic text-slate-600">&ldquo;{f.quote}&rdquo;</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* SLA Rules & Versions */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">SLA Rules & Version History</h2>
          <p className="text-xs text-slate-500">
            Approved rule versions are immutable and govern deterministic credit calculation
          </p>
        </div>

        {rules.length === 0 ? (
          <EmptyState
            title="No SLA rules defined"
            description="Create a rule manually or from an extracted contract proposal."
          />
        ) : (
          <div className="space-y-4">
            {rules.map((rule) => (
              <div key={rule.id} className="rounded-xl border border-slate-200 bg-white shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{rule.name}</h3>
                    <p className="text-xs text-slate-500">
                      Service: <strong>{serviceName(rule.service_id)}</strong> • Scope:{' '}
                      {customerName(rule.customer_id)}
                    </p>
                  </div>
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() => {
                        const latestV = rule.versions[rule.versions.length - 1]
                        setRulePreset({
                          mode: 'create_version',
                          rule,
                          initialTerms: latestV?.terms,
                        })
                        setRuleModalOpen(true)
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus className="h-3.5 w-3.5" /> New Draft Version
                    </button>
                  ) : null}
                </div>

                <div className="divide-y divide-slate-100">
                  {[...rule.versions].reverse().map((v) => {
                    const t = v.terms
                    return (
                      <div key={v.id} className="space-y-3 px-5 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                              v{v.version}
                            </span>
                            <StatusBadge status={v.status} />
                            <span className="text-xs font-medium text-slate-700">
                              Effective {v.effective_from}
                            </span>
                            <span className="text-xs text-slate-500">
                              • {summarizeRuleType(t)} • {t.currency?.toUpperCase()} • {t.timezone}
                            </span>
                          </div>

                          {isAdmin && v.status === 'draft' ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setDecisionTarget({ rule, version: v, decision: 'reject' })
                                }
                                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                Reject
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDecisionTarget({ rule, version: v, decision: 'approve' })
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve Rule
                              </button>
                            </div>
                          ) : null}
                        </div>

                        {/* Structured Terms Summary */}
                        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs md:grid-cols-4">
                          <div>
                            <span className="block text-[11px] font-medium text-slate-500">Uptime & Coverage</span>
                            <span className="font-semibold text-slate-800">
                              {t.uptime_commitment ? `${t.uptime_commitment}%` : 'Per-minute'} •{' '}
                              {t.coverage?.mode ?? '24x7'}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[11px] font-medium text-slate-500">Exclusions / Grace</span>
                            <span className="text-slate-800">
                              Maint: {t.maintenance?.excluded ? `excl (${t.maintenance.min_notice_hours}h notice)` : 'incl'} • Grace {t.grace_seconds ?? 0}s
                            </span>
                          </div>
                          <div>
                            <span className="block text-[11px] font-medium text-slate-500">Rates / Tiers</span>
                            <span className="text-slate-800">
                              {t.threshold?.tiers?.length
                                ? t.threshold.tiers
                                    .map((tier) =>
                                      `<${tier.below}%→${tier.percent ? `${tier.percent}%` : formatMinorCurrency(tier.amount_minor, t.currency)}`,
                                    )
                                    .join(', ')
                                : ''}
                              {t.per_minute
                                ? `${t.threshold ? ' + ' : ''}${
                                    t.per_minute.rate_minor
                                      ? `${formatMinorCurrency(Number(t.per_minute.rate_minor), t.currency)}/min`
                                      : `${t.per_minute.fee_multiplier}x fee`
                                  }`
                                : ''}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[11px] font-medium text-slate-500">Caps & Approval</span>
                            <span className="text-slate-800">
                              {t.caps?.monthly_fee_percent ? `${t.caps.monthly_fee_percent}% fee cap` : ''}
                              {t.caps?.monthly_minor
                                ? ` ${formatMinorCurrency(t.caps.monthly_minor, t.currency)}/mo`
                                : ''}
                              {!t.caps?.monthly_fee_percent && !t.caps?.monthly_minor && !t.caps?.annual_minor
                                ? 'No caps'
                                : ''}
                              {v.approved_at ? ` • Approved ${formatDateTime(v.approved_at)}` : ''}
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Upload Contract Modal */}
      <Modal
        open={uploadOpen}
        title="Upload SLA Contract"
        subtitle="Supported formats: PDF, DOCX, TXT (max 10 MB). Omit file to log a manual contract record."
        onClose={() => setUploadOpen(false)}
      >
        <form onSubmit={handleUploadContract} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Contract Title *</label>
            <input
              type="text"
              required
              value={cTitle}
              onChange={(e) => setCTitle(e.target.value)}
              placeholder="Enterprise Master Service Agreement"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Service *</label>
              <select
                required
                value={cServiceId}
                onChange={(e) => setCServiceId(e.target.value)}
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
              <label className="block text-xs font-semibold text-slate-700">Customer (optional)</label>
              <select
                value={cCustomerId}
                onChange={(e) => setCCustomerId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Standard contract</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {contracts.length > 0 ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Amendment to Existing Contract (optional)
              </label>
              <select
                value={cAmendmentOf}
                onChange={(e) => setCAmendmentOf(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">New contract</option>
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div>
            <label className="block text-xs font-semibold text-slate-700">Contract Document (PDF/DOCX/TXT)</label>
            <input
              type="file"
              accept=".pdf,.docx,.txt"
              onChange={(e) => setCFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {uploading ? 'Uploading...' : 'Upload Contract'}
            </button>
          </div>
        </form>
      </Modal>

      {/* SLA Rule Form Modal */}
      <SlaRuleFormModal
        open={ruleModalOpen}
        preset={rulePreset}
        services={services}
        customers={customers}
        onClose={() => setRuleModalOpen(false)}
        onSaved={loadData}
      />

      {/* Approve / Reject Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(decisionTarget)}
        title={
          decisionTarget?.decision === 'approve'
            ? `Approve ${decisionTarget.rule.name} v${decisionTarget.version.version}?`
            : `Reject ${decisionTarget?.rule.name} v${decisionTarget?.version.version}?`
        }
        description={
          decisionTarget?.decision === 'approve'
            ? `Approved SLA terms become immutable and apply starting ${decisionTarget.version.effective_from}.`
            : 'Rejecting marks this draft version closed and records the decision in the audit log.'
        }
        confirmLabel={decisionTarget?.decision === 'approve' ? 'Approve Rule' : 'Reject Rule'}
        variant={decisionTarget?.decision === 'reject' ? 'danger' : 'primary'}
        showNote
        noteRequired={decisionTarget?.decision === 'reject'}
        busy={deciding}
        onClose={() => setDecisionTarget(null)}
        onConfirm={handleRuleDecision}
      />
    </div>
  )
}
