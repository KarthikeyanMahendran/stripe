import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type {
  CustomerOut,
  RuleOut,
  ServiceOut,
  SlaTerms,
  SlaTier,
  TimeWindow,
  Weekday,
} from '../../api/types'
import { Modal } from '../ui/Modal'
import { useToast } from '../../contexts/ToastContext'

const WEEKDAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

function defaultEffectiveMonth(): string {
  const d = new Date()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
}

function normalizeFirstOfMonth(raw?: string | null): string {
  if (!raw) return defaultEffectiveMonth()
  const match = /^(\d{4})-(\d{2})/.exec(raw)
  if (match) return `${match[1]}-${match[2]}-01`
  return defaultEffectiveMonth()
}

export interface RuleModalPreset {
  mode: 'create_rule' | 'create_version'
  rule?: RuleOut
  serviceId?: string
  customerId?: string | null
  contractVersionId?: string | null
  effectiveDate?: string | null
  initialTerms?: Partial<SlaTerms>
  suggestedName?: string
}

export function SlaRuleFormModal({
  open,
  preset,
  services,
  customers,
  onClose,
  onSaved,
}: {
  open: boolean
  preset: RuleModalPreset | null
  services: ServiceOut[]
  customers: CustomerOut[]
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  if (!open || !preset) return null
  return (
    <SlaRuleFormModalBody
      preset={preset}
      services={services}
      customers={customers}
      onClose={onClose}
      onSaved={onSaved}
    />
  )
}

function SlaRuleFormModalBody({
  preset,
  services,
  customers,
  onClose,
  onSaved,
}: {
  preset: RuleModalPreset
  services: ServiceOut[]
  customers: CustomerOut[]
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  const { pushToast } = useToast()
  const t = preset.initialTerms ?? {}
  const hasThresholdInit = Boolean(t.threshold?.tiers?.length)
  const hasPerMinInit = Boolean(t.per_minute)

  const [name, setName] = useState(preset.rule?.name ?? preset.suggestedName ?? 'Standard SLA')
  const [serviceId, setServiceId] = useState(preset.rule?.service_id ?? preset.serviceId ?? services[0]?.id ?? '')
  const [customerId, setCustomerId] = useState(preset.rule?.customer_id ?? preset.customerId ?? '')
  const [effectiveFrom, setEffectiveFrom] = useState(normalizeFirstOfMonth(preset.effectiveDate))
  const [contractVersionId] = useState(preset.contractVersionId ?? '')

  const [currency, setCurrency] = useState((t.currency ?? 'inr').toLowerCase())
  const [timezone, setTimezone] = useState(t.timezone ?? 'Asia/Kolkata')
  const [uptimeCommitment, setUptimeCommitment] = useState(
    t.uptime_commitment != null ? String(t.uptime_commitment) : '99.9',
  )
  const [coverageMode, setCoverageMode] = useState<'24x7' | 'schedule'>(t.coverage?.mode ?? '24x7')
  const [weekly, setWeekly] = useState<Partial<Record<Weekday, TimeWindow[]>>>(
    t.coverage?.weekly && Object.keys(t.coverage.weekly).length > 0
      ? t.coverage.weekly
      : {
          mon: [{ start: '09:00', end: '18:00' }],
          tue: [{ start: '09:00', end: '18:00' }],
          wed: [{ start: '09:00', end: '18:00' }],
          thu: [{ start: '09:00', end: '18:00' }],
          fri: [{ start: '09:00', end: '18:00' }],
        },
  )
  const [holidaysText, setHolidaysText] = useState((t.coverage?.holidays ?? []).join(', '))

  const [maintExcluded, setMaintExcluded] = useState(t.maintenance?.excluded ?? true)
  const [maintMinNotice, setMaintMinNotice] = useState(String(t.maintenance?.min_notice_hours ?? 48))
  const [maintReducesDenom, setMaintReducesDenom] = useState(t.maintenance?.reduces_denominator ?? false)

  const [minDurationSec, setMinDurationSec] = useState(String(t.min_duration_seconds ?? 0))
  const [graceSec, setGraceSec] = useState(String(t.grace_seconds ?? 0))
  const [mergeGapSec, setMergeGapSec] = useState(String(t.merge_gap_seconds ?? 0))

  const [useThreshold, setUseThreshold] = useState(hasThresholdInit || !hasPerMinInit)
  const [tiers, setTiers] = useState<Array<{ below: string; mode: 'percent' | 'amount_minor'; value: string }>>(
    t.threshold?.tiers?.length
      ? t.threshold.tiers.map((tier) => ({
          below: String(tier.below),
          mode: tier.amount_minor != null ? 'amount_minor' : 'percent',
          value: String(tier.amount_minor ?? tier.percent ?? '10'),
        }))
      : [{ below: '99.9', mode: 'percent', value: '10' }],
  )

  const [usePerMinute, setUsePerMinute] = useState(hasPerMinInit)
  const [pmBasis, setPmBasis] = useState<'rate_minor' | 'fee_multiplier'>(
    t.per_minute?.fee_multiplier != null ? 'fee_multiplier' : 'rate_minor',
  )
  const [pmValue, setPmValue] = useState(
    t.per_minute?.fee_multiplier != null
      ? String(t.per_minute.fee_multiplier)
      : String(t.per_minute?.rate_minor ?? '5000'),
  )
  const [pmRounding, setPmRounding] = useState<'exact' | 'up' | 'down'>(
    t.per_minute?.minute_rounding ?? 'up',
  )

  const [combination, setCombination] = useState<'greater_of' | 'additive'>(t.combination ?? 'greater_of')

  const [capPerIncident, setCapPerIncident] = useState(
    t.caps?.per_incident_minor != null ? String(t.caps.per_incident_minor) : '',
  )
  const [capMonthly, setCapMonthly] = useState(
    t.caps?.monthly_minor != null ? String(t.caps.monthly_minor) : '',
  )
  const [capMonthlyPct, setCapMonthlyPct] = useState(
    t.caps?.monthly_fee_percent != null ? String(t.caps.monthly_fee_percent) : '',
  )
  const [capAnnual, setCapAnnual] = useState(
    t.caps?.annual_minor != null ? String(t.caps.annual_minor) : '',
  )

  const [floorMinor, setFloorMinor] = useState(t.floor_minor != null ? String(t.floor_minor) : '')
  const [rounding, setRounding] = useState<'half_up' | 'half_even' | 'down'>(t.rounding ?? 'half_up')
  const [expiryDays, setExpiryDays] = useState(t.expiry_days != null ? String(t.expiry_days) : '')
  const [claimRequired, setClaimRequired] = useState(Boolean(t.claim_required))
  const [claimDeadlineDays, setClaimDeadlineDays] = useState(
    t.claim_deadline_days != null ? String(t.claim_deadline_days) : '',
  )
  const [remedy, setRemedy] = useState<'invoice_credit' | 'refund' | 'other'>(t.remedy ?? 'invoice_credit')

  const [jsonMode, setJsonMode] = useState(false)
  const [rawJson, setRawJson] = useState(JSON.stringify(t, null, 2))
  const [saving, setSaving] = useState(false)

  const buildTermsObject = (): SlaTerms => {
    const parsedHolidays = holidaysText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    const builtTiers: SlaTier[] = tiers.map((t) =>
      t.mode === 'amount_minor'
        ? { below: t.below, amount_minor: Number.parseInt(t.value, 10) }
        : { below: t.below, percent: t.value },
    )

    const terms: SlaTerms = {
      currency: currency.trim().toLowerCase(),
      timezone: timezone.trim(),
      measurement_period: 'monthly',
      coverage:
        coverageMode === 'schedule'
          ? { mode: 'schedule', weekly, holidays: parsedHolidays }
          : { mode: '24x7', weekly: {}, holidays: parsedHolidays },
      maintenance: {
        excluded: maintExcluded,
        min_notice_hours: Number.parseInt(maintMinNotice || '0', 10),
        reduces_denominator: maintReducesDenom,
      },
      min_duration_seconds: Number.parseInt(minDurationSec || '0', 10),
      grace_seconds: Number.parseInt(graceSec || '0', 10),
      merge_gap_seconds: Number.parseInt(mergeGapSec || '0', 10),
      uptime_commitment: uptimeCommitment.trim() || null,
      threshold: useThreshold ? { tiers: builtTiers } : null,
      per_minute: usePerMinute
        ? {
            rate_minor: pmBasis === 'rate_minor' ? pmValue.trim() : null,
            fee_multiplier: pmBasis === 'fee_multiplier' ? pmValue.trim() : null,
            minute_rounding: pmRounding,
          }
        : null,
      combination: useThreshold && usePerMinute ? combination : null,
      caps: {
        per_incident_minor: capPerIncident.trim() ? Number.parseInt(capPerIncident, 10) : null,
        monthly_minor: capMonthly.trim() ? Number.parseInt(capMonthly, 10) : null,
        monthly_fee_percent: capMonthlyPct.trim() || null,
        annual_minor: capAnnual.trim() ? Number.parseInt(capAnnual, 10) : null,
      },
      floor_minor: floorMinor.trim() ? Number.parseInt(floorMinor, 10) : null,
      rounding,
      expiry_days: expiryDays.trim() ? Number.parseInt(expiryDays, 10) : null,
      claim_required: claimRequired,
      claim_deadline_days: claimDeadlineDays.trim() ? Number.parseInt(claimDeadlineDays, 10) : null,
      remedy,
    }
    return terms
  }

  const handleToggleJson = () => {
    if (!jsonMode) {
      setRawJson(JSON.stringify(buildTermsObject(), null, 2))
      setJsonMode(true)
    } else {
      setJsonMode(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!preset) return

    if (!/^\d{4}-\d{2}-01$/.test(effectiveFrom)) {
      pushToast({
        variant: 'error',
        title: 'Invalid effective date',
        description: 'Effective date must be the 1st day of a month (YYYY-MM-01).',
      })
      return
    }

    let terms: SlaTerms
    if (jsonMode) {
      try {
        terms = JSON.parse(rawJson) as SlaTerms
      } catch {
        pushToast({ variant: 'error', title: 'Invalid JSON', description: 'Fix JSON syntax before submitting.' })
        return
      }
    } else {
      if (!useThreshold && !usePerMinute) {
        pushToast({
          variant: 'error',
          title: 'Rule type required',
          description: 'Enable at least Threshold tiers or Per-minute compensation.',
        })
        return
      }
      terms = buildTermsObject()
    }

    setSaving(true)
    try {
      if (preset.mode === 'create_version' && preset.rule) {
        await api.createSlaRuleVersion(preset.rule.id, {
          terms,
          effective_from: effectiveFrom,
          contract_version_id: contractVersionId.trim() || null,
        })
        pushToast({ variant: 'success', title: 'New SLA draft version created' })
      } else {
        await api.createSlaRule({
          service_id: serviceId,
          customer_id: customerId || null,
          name: name.trim(),
          terms,
          effective_from: effectiveFrom,
          contract_version_id: contractVersionId.trim() || null,
        })
        pushToast({ variant: 'success', title: 'Draft SLA rule created', description: 'Ready for review & approval.' })
      }
      onClose()
      await onSaved()
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not save SLA rule', description: describeApiError(err) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      maxWidth="max-w-3xl"
      title={preset.mode === 'create_version' ? `New Version for ${preset.rule?.name}` : 'Create SLA Rule (Draft)'}
      subtitle="Draft rules require human approval before taking effect. Effective date must be the 1st of a month."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleToggleJson}
            className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {jsonMode ? 'Switch to Form Builder' : 'Inspect / Edit Raw Terms JSON'}
          </button>
        </div>

        {/* Scope & Effective Date */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {preset.mode === 'create_rule' ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Rule Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Service *</label>
                <select
                  required
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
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
                <label className="block text-xs font-semibold text-slate-700">Customer Scope (optional)</label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Standard rule (all customers)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Effective From (1st of Month) *
            </label>
            <input
              type="date"
              required
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {jsonMode ? (
          <div>
            <label className="block text-xs font-semibold text-slate-700">SlaTerms JSON</label>
            <textarea
              rows={16}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100"
            />
          </div>
        ) : (
          <div className="space-y-5">
            {/* Core Parameters */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Currency (ISO) *</label>
                <input
                  type="text"
                  required
                  maxLength={3}
                  pattern="[a-z]{3}"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toLowerCase())}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">IANA Timezone *</label>
                <input
                  type="text"
                  required
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  placeholder="Asia/Kolkata or UTC"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Uptime Target (%)</label>
                <input
                  type="text"
                  value={uptimeCommitment}
                  onChange={(e) => setUptimeCommitment(e.target.value)}
                  placeholder="99.9"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            {/* Coverage & Maintenance */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">Coverage Schedule & Exclusions</span>
                <div className="flex items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="radio"
                      checked={coverageMode === '24x7'}
                      onChange={() => setCoverageMode('24x7')}
                    />
                    24x7
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="radio"
                      checked={coverageMode === 'schedule'}
                      onChange={() => setCoverageMode('schedule')}
                    />
                    Business Schedule
                  </label>
                </div>
              </div>

              {coverageMode === 'schedule' ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {WEEKDAYS.map((day) => {
                    const win = weekly[day]?.[0]
                    return (
                      <div key={day} className="flex items-center gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={Boolean(win)}
                          onChange={(e) =>
                            setWeekly((prev) => ({
                              ...prev,
                              [day]: e.target.checked ? [{ start: '09:00', end: '18:00' }] : [],
                            }))
                          }
                        />
                        <span className="w-8 font-semibold uppercase text-slate-700">{day}</span>
                        {win ? (
                          <>
                            <input
                              type="text"
                              value={win.start}
                              onChange={(e) =>
                                setWeekly((prev) => ({
                                  ...prev,
                                  [day]: [{ ...win, start: e.target.value }],
                                }))
                              }
                              className="w-16 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-xs"
                            />
                            <span>–</span>
                            <input
                              type="text"
                              value={win.end}
                              onChange={(e) =>
                                setWeekly((prev) => ({
                                  ...prev,
                                  [day]: [{ ...win, end: e.target.value }],
                                }))
                              }
                              className="w-16 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-xs"
                            />
                          </>
                        ) : (
                          <span className="text-slate-400">Off</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Public Holidays (YYYY-MM-DD, comma-sep)
                  </label>
                  <input
                    type="text"
                    value={holidaysText}
                    onChange={(e) => setHolidaysText(e.target.value)}
                    placeholder="2026-12-25"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">Min Maintenance Notice (hrs)</label>
                  <input
                    type="number"
                    min={0}
                    value={maintMinNotice}
                    onChange={(e) => setMaintMinNotice(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
                <div className="flex flex-col justify-end gap-1.5 text-xs">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={maintExcluded}
                      onChange={(e) => setMaintExcluded(e.target.checked)}
                    />
                    Exclude noticed maintenance
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={maintReducesDenom}
                      onChange={(e) => setMaintReducesDenom(e.target.checked)}
                    />
                    Reduce SLA denominator
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">Min Duration (sec)</label>
                  <input
                    type="number"
                    min={0}
                    value={minDurationSec}
                    onChange={(e) => setMinDurationSec(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">Grace Window (sec)</label>
                  <input
                    type="number"
                    min={0}
                    value={graceSec}
                    onChange={(e) => setGraceSec(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">Merge Gap (sec)</label>
                  <input
                    type="number"
                    min={0}
                    value={mergeGapSec}
                    onChange={(e) => setMergeGapSec(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Compensation Rules */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-4">
              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-800">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={useThreshold}
                    onChange={(e) => setUseThreshold(e.target.checked)}
                  />
                  Monthly Availability Threshold Tiers
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={usePerMinute}
                    onChange={(e) => setUsePerMinute(e.target.checked)}
                  />
                  Per-Minute Outage Credit
                </label>
                {useThreshold && usePerMinute ? (
                  <div className="ml-auto flex items-center gap-2">
                    <span className="text-slate-500">Combination:</span>
                    <select
                      value={combination}
                      onChange={(e) => setCombination(e.target.value as 'greater_of' | 'additive')}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      <option value="greater_of">Greater of</option>
                      <option value="additive">Additive</option>
                    </select>
                  </div>
                ) : null}
              </div>

              {useThreshold ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Threshold Tiers
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setTiers((prev) => [...prev, { below: '99.0', mode: 'percent', value: '25' }])
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      <Plus className="h-3 w-3" /> Add tier
                    </button>
                  </div>
                  {tiers.map((tier, idx) => (
                    <div key={idx} className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-slate-600">Below (%)</span>
                      <input
                        type="text"
                        value={tier.below}
                        onChange={(e) =>
                          setTiers((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, below: e.target.value } : item)),
                          )
                        }
                        className="w-24 rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                      <select
                        value={tier.mode}
                        onChange={(e) =>
                          setTiers((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, mode: e.target.value as 'percent' | 'amount_minor' } : item,
                            ),
                          )
                        }
                        className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        <option value="percent">% of monthly fee</option>
                        <option value="amount_minor">Fixed minor units</option>
                      </select>
                      <input
                        type="text"
                        value={tier.value}
                        onChange={(e) =>
                          setTiers((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)),
                          )
                        }
                        className="w-28 rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                      {tiers.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => setTiers((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {usePerMinute ? (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">Per-Minute Basis</label>
                    <select
                      value={pmBasis}
                      onChange={(e) => setPmBasis(e.target.value as 'rate_minor' | 'fee_multiplier')}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="rate_minor">Fixed Rate (minor units/min)</option>
                      <option value="fee_multiplier">Fee Multiplier</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">Value *</label>
                    <input
                      type="text"
                      required={usePerMinute}
                      value={pmValue}
                      onChange={(e) => setPmValue(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">Minute Rounding</label>
                    <select
                      value={pmRounding}
                      onChange={(e) => setPmRounding(e.target.value as 'exact' | 'up' | 'down')}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="up">Round up</option>
                      <option value="exact">Exact</option>
                      <option value="down">Round down</option>
                    </select>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Caps & Remedies */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Per-Incident Cap (minor)</label>
                <input
                  type="number"
                  min={0}
                  value={capPerIncident}
                  onChange={(e) => setCapPerIncident(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Monthly Cap (minor)</label>
                <input
                  type="number"
                  min={0}
                  value={capMonthly}
                  onChange={(e) => setCapMonthly(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Monthly Fee Cap (%)</label>
                <input
                  type="text"
                  value={capMonthlyPct}
                  onChange={(e) => setCapMonthlyPct(e.target.value)}
                  placeholder="e.g. 50"
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Annual Cap (minor)</label>
                <input
                  type="number"
                  min={0}
                  value={capAnnual}
                  onChange={(e) => setCapAnnual(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Remedy</label>
                <select
                  value={remedy}
                  onChange={(e) => setRemedy(e.target.value as 'invoice_credit' | 'refund' | 'other')}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="invoice_credit">Invoice Credit</option>
                  <option value="refund">Refund (manual)</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Rounding</label>
                <select
                  value={rounding}
                  onChange={(e) => setRounding(e.target.value as 'half_up' | 'half_even' | 'down')}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="half_up">Half up</option>
                  <option value="half_even">Half even</option>
                  <option value="down">Down</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Floor (minor)</label>
                <input
                  type="number"
                  min={0}
                  value={floorMinor}
                  onChange={(e) => setFloorMinor(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Expiry (days)</label>
                <input
                  type="number"
                  min={1}
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={claimRequired}
                  onChange={(e) => setClaimRequired(e.target.checked)}
                />
                Customer claim required before approval
              </label>
              {claimRequired ? (
                <div className="flex items-center gap-2">
                  <span className="text-slate-600">Claim deadline (days):</span>
                  <input
                    type="number"
                    min={1}
                    value={claimDeadlineDays}
                    onChange={(e) => setClaimDeadlineDays(e.target.value)}
                    className="w-20 rounded border border-slate-300 px-2 py-1 text-xs tabular-nums"
                  />
                </div>
              ) : null}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Draft SLA Rule'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
