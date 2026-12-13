export type Role = 'admin' | 'finance' | 'viewer' | 'customer'

export type IncidentStatus =
  | 'detected'
  | 'verifying'
  | 'confirmed'
  | 'resolved'
  | 'evaluated'
  | 'dismissed'

export type CreditStatus =
  | 'pending_approval'
  | 'approved'
  | 'applied'
  | 'rejected'
  | 'superseded'
  | 'settlement_failed'
  | 'expired'

export type CreditEntryType = 'credit' | 'adjustment' | 'reversal'
export type BatchStatus = 'processing' | 'applied' | 'failed' | 'voided'
export type RuleVersionStatus = 'draft' | 'approved' | 'rejected'
export type EndpointHealth = 'unknown' | 'healthy' | 'unhealthy'
export type ProbeOutcome = 'success' | 'failure' | 'monitor_error'
export type ExtractionStatus = 'none' | 'completed' | 'failed'
export type EvaluationStatus =
  | 'created'
  | 'unchanged'
  | 'period_open'
  | 'no_rule'
  | 'preview'
  | 'error'

export interface ApiErrorDetail {
  field: string
  message: string
}

export interface ApiErrorPayload {
  error: {
    code: string
    message: string
    details?: ApiErrorDetail[]
  }
}

export interface TokenResponse {
  access_token: string
  token_type: string
  role: Role
}

export interface UserOut {
  id: string
  provider_id: string
  email: string
  role: Role
  customer_id: string | null
}

export interface UserCreateIn {
  email: string
  password: string
  role: Role
  customer_id?: string | null
}

export interface ComponentOut {
  id: string
  name: string
  region: string | null
}

export interface ServiceOut {
  id: string
  name: string
  description: string
  components: ComponentOut[]
}

export interface ServiceCreateIn {
  name: string
  description: string
  components: string[]
}

export interface EndpointOut {
  id: string
  service_id: string
  component_id: string | null
  url: string
  method: string
  expected_status: number
  interval_seconds: number
  timeout_ms: number
  failure_threshold: number
  recovery_threshold: number
  probe_source: string
  active: boolean
  health: EndpointHealth
  last_probed_at: string | null
  has_headers: boolean
}

export interface EndpointCreateIn {
  url: string
  component_id?: string | null
  method: 'GET' | 'HEAD' | 'POST'
  expected_status: number
  expected_body?: string | null
  interval_seconds: number
  timeout_ms: number
  headers?: Record<string, string> | null
  probe_source?: string
  failure_threshold: number
  recovery_threshold: number
}

export interface ProbeOut {
  id: string
  endpoint_id: string
  probed_at: string
  outcome: ProbeOutcome
  status_code: number | null
  latency_ms: number | null
  source: string
  evidence: Record<string, unknown>
}

export interface ProbeRunResult {
  endpoint_id: string
  outcome: ProbeOutcome
  status_code: number | null
  latency_ms: number | null
}

export interface ServiceHealthOut {
  status: EndpointHealth
  endpoints: EndpointOut[]
  open_incidents: IncidentOut[]
  recent_probes: ProbeOut[]
}

export interface MaintenanceIn {
  starts_at: string
  ends_at: string
  announced_at?: string | null
  description?: string
}

export interface MaintenanceOut {
  id: string
  service_id: string
  starts_at: string
  ends_at: string
  announced_at: string
  description: string
}

export interface IncidentOut {
  id: string
  service_id: string
  component_id: string | null
  status: IncidentStatus
  started_at: string
  ended_at: string | null
  source: string
  summary: string
  client_message?: string
}

export interface IncidentEventOut {
  from_status: string | null
  to_status: string
  actor_user_id: string | null
  note: string
  evidence: Record<string, unknown>
  created_at: string
}

export interface IncidentDetail extends IncidentOut {
  events: IncidentEventOut[]
}

export interface IncidentCreateIn {
  service_id: string
  component_id?: string | null
  started_at: string
  ended_at?: string | null
  note: string
}

export interface CustomerOut {
  id: string
  name: string
  email: string
  stripe_customer_id: string | null
  alert_webhook_configured?: boolean
}

export interface CustomerCreateIn {
  name: string
  email: string
  stripe_customer_id?: string | null
}

export interface SubscriptionOut {
  id: string
  customer_id: string
  service_id: string
  component_id: string | null
  monthly_fee_minor: number
  currency: string
  starts_on: string
  ends_on: string | null
  stripe_subscription_id: string | null
}

export interface SubscriptionCreateIn {
  customer_id: string
  service_id: string
  component_id?: string | null
  monthly_fee_minor: number
  currency: string
  starts_on: string
  ends_on?: string | null
  stripe_subscription_id?: string | null
}

export interface ContractVersionOut {
  id: string
  version: number
  filename: string | null
  media_type: string | null
  sha256: string | null
  extraction_status: ExtractionStatus
  created_at: string
}

export interface ContractOut {
  id: string
  service_id: string
  customer_id: string | null
  title: string
  versions: ContractVersionOut[]
}

export interface ProposedField {
  name: string
  value_json: string
  clause: string
  page: number | null
  quote: string
  confidence: 'high' | 'medium' | 'low'
}

export interface ExtractionPayload {
  fields: ProposedField[]
  effective_date: string | null
  missing: string[]
  ambiguities: string[]
  proposed_terms: Partial<SlaTerms>
  problems: string[]
  model?: string
}

export interface ExtractionOut {
  contract_version_id: string
  status: ExtractionStatus
  extraction: ExtractionPayload | null
}

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

export interface TimeWindow {
  start: string
  end: string
}

export interface SlaCoverage {
  mode: '24x7' | 'schedule'
  weekly?: Partial<Record<Weekday, TimeWindow[]>>
  holidays?: string[]
}

export interface SlaMaintenance {
  excluded: boolean
  min_notice_hours: number
  reduces_denominator?: boolean
}

export interface SlaTier {
  below: string | number
  percent?: string | number | null
  amount_minor?: number | null
}

export interface SlaThreshold {
  tiers: SlaTier[]
}

export interface SlaPerMinute {
  rate_minor?: string | number | null
  fee_multiplier?: string | number | null
  minute_rounding?: 'exact' | 'up' | 'down'
}

export interface SlaCaps {
  per_incident_minor?: number | null
  monthly_minor?: number | null
  monthly_fee_percent?: string | number | null
  annual_minor?: number | null
}

export interface SlaTerms {
  currency: string
  timezone: string
  measurement_period?: 'monthly'
  coverage?: SlaCoverage
  maintenance?: SlaMaintenance
  components?: string[]
  min_duration_seconds?: number
  grace_seconds?: number
  merge_gap_seconds?: number
  uptime_commitment?: string | number | null
  threshold?: SlaThreshold | null
  per_minute?: SlaPerMinute | null
  combination?: 'greater_of' | 'additive' | null
  caps?: SlaCaps
  floor_minor?: number | null
  rounding?: 'half_up' | 'half_even' | 'down'
  expiry_days?: number | null
  claim_required?: boolean
  claim_deadline_days?: number | null
  remedy?: 'invoice_credit' | 'refund' | 'other'
}

export interface RuleVersionOut {
  id: string
  rule_id: string
  version: number
  status: RuleVersionStatus
  effective_from: string
  contract_version_id: string | null
  terms: SlaTerms & Record<string, unknown>
  approved_by: string | null
  approved_at: string | null
}

export interface RuleOut {
  id: string
  service_id: string
  customer_id: string | null
  name: string
  versions: RuleVersionOut[]
}

export interface RuleCreateIn {
  service_id: string
  customer_id?: string | null
  name: string
  terms: SlaTerms
  effective_from: string
  contract_version_id?: string | null
}

export interface RuleVersionCreateIn {
  terms: SlaTerms
  effective_from: string
  contract_version_id?: string | null
}

export interface CreditOut {
  id: string
  kind?: CreditKind
  customer_id: string
  subscription_id: string
  service_id: string
  incident_id: string | null
  rule_version_id: string
  entry_type: CreditEntryType
  reverses_id: string | null
  currency: string
  amount_minor: number
  status: CreditStatus
  period_start: string
  claim_required: boolean
  claim_deadline: string | null
  claimed_at: string | null
  expires_at: string | null
  created_at: string
  approved_at: string | null
  applied_at: string | null
  batch_id: string | null
}

export interface CreditCalculationIncident {
  incident_ids: string[]
  raw_seconds: string
  eligible_seconds: string
  excluded_reason?: string
  per_minute_minor?: string
}

export interface CreditCalculationBreakdown {
  engine_version?: string
  period?: {
    year: number
    month: number
    start: string
    end: string
  }
  eligible_period_seconds?: string
  eligible_downtime_seconds?: string
  availability_percent?: string
  uptime_commitment?: string | null
  monthly_fee_minor?: number
  incidents?: CreditCalculationIncident[]
  tier?: SlaTier | null
  threshold_minor?: string
  per_minute_minor?: string
  combination?: string | null
  before_caps_minor?: string
  caps_applied?: string[]
  annual_used_minor?: number
  total_minor?: number
}

export interface CreditEvidenceItem {
  incident_id: string
  started_at: string
  ended_at: string | null
  source: string
}

export interface CreditSnapshot {
  calculation?: CreditCalculationBreakdown
  terms?: SlaTerms & Record<string, unknown>
  rule_version?: number
  previously_recorded_minor?: number
  delta_minor?: number
  evidence?: CreditEvidenceItem[]
  reverses?: string
  note?: string
}

export interface CreditDetail extends CreditOut {
  snapshot: CreditSnapshot
  incident_ids: string[]
  stripe_invoice_id: string | null
  stripe_object_id: string | null
}

export interface BatchOut {
  id: string
  customer_id: string
  currency: string
  amount_minor: number
  mechanism: 'invoice_item' | 'credit_note'
  status: BatchStatus
  stripe_invoice_id: string | null
  stripe_object_id: string | null
  attempts: number
  error: string | null
  created_at: string
  applied_at: string | null
}

export interface SettleOut {
  batches: BatchOut[]
  skipped: Array<{
    customer_id?: string
    credit_id?: string
    currency?: string
    reason: string
  }>
}

export interface ReconcileOut {
  retried: number
  voided: number
  updated: number
  errors: number
}

export interface EvaluationOut {
  subscription_id: string
  status: EvaluationStatus
  credit_id: string | null
  amount_minor: number | null
  breakdown: CreditCalculationBreakdown | null
  error: string | null
}

export interface IntegrationOut {
  kind: string
  account_id: string | null
  webhook_configured: boolean
}

export interface StripeConnectIn {
  secret_key: string
  webhook_secret?: string | null
}

export interface NotificationOut {
  id: string
  customer_id: string | null
  kind: string
  message: string
  created_at: string
  read_at: string | null
}

export interface AuditOut {
  actor_user_id: string | null
  action: string
  entity_type: string
  entity_id: string
  detail: Record<string, unknown>
  created_at: string
}

export interface PortalService {
  service_id: string
  name: string
  status: 'operational' | 'disrupted'
}

export interface PortalCredit {
  id: string
  service_id: string
  currency: string
  amount_minor: number
  status: CreditStatus
  period_start: string
  created_at: string
  applied_at: string | null
  explanation: {
    period?: { year: number; month: number; start: string; end: string }
    availability_percent?: string
    uptime_commitment?: string | null
    eligible_downtime_seconds?: string
    caps_applied?: string[]
    note?: string | null
  }
}

export interface PortalStripeInvoice {
  id: string
  number: string | null
  status: string | null
  currency: string | null
  total: number | null
  amount_due: number | null
  amount_remaining: number | null
  hosted_invoice_url: string | null
}

export interface PortalAppliedCreditRef {
  stripe_invoice_id: string | null
  amount_minor: number
  currency: string
  mechanism: 'invoice_item' | 'credit_note'
  applied_at: string | null
}

export interface PortalInvoicesOut {
  invoices_available: boolean
  invoices: PortalStripeInvoice[]
  credits_applied: PortalAppliedCreditRef[]
}

// Trust, client alerts, goodwill, payments
export type CreditKind = 'sla' | 'goodwill'
export type AlertStatus = 'pending' | 'sent' | 'failed' | 'not_configured' | 'suppressed'

export interface SettingsOut {
  name: string
  shadow_mode: boolean
  goodwill_budget: Record<string, number>
}

export interface ClientAlertOut {
  id: string
  customer_id: string
  incident_id: string
  kind: 'incident_confirmed' | 'incident_resolved'
  status: AlertStatus
  attempts: number
  last_error: string | null
  payload: { message?: string; service?: string; type?: string } & Record<string, unknown>
  created_at: string
  sent_at: string | null
}

export interface AlertWebhookOut {
  url: string | null
  signing_secret: string | null
}

export interface PortalAlert {
  id: string
  incident_id: string
  kind: 'incident_confirmed' | 'incident_resolved'
  message: string
  created_at: string
}

export interface ImpactClient {
  customer_id: string
  customer_name: string
  subscription_id: string
  currency: string
  monthly_fee_minor: number
  annual_revenue_minor: number
  estimated_period_credit_minor: number | null
  estimate_status: string | null
  credit_recorded_minor: number
  goodwill_minor: number
  alert_status: AlertStatus | null
}

export interface ImpactOut {
  incident_id: string
  status: IncidentStatus
  started_at: string
  ended_at: string | null
  clients: ImpactClient[]
  totals: Array<{
    currency: string
    clients: number
    annual_revenue_minor: number
    estimated_period_credit_minor: number
    credit_recorded_minor: number
    goodwill_minor: number
  }>
}

export interface PaymentOut {
  id: string
  customer_id: string
  stripe_invoice_id: string
  stripe_subscription_id: string | null
  currency: string
  amount_paid_minor: number
  paid_at: string
}

export interface BacktestIn {
  terms: SlaTerms
  clients: Array<{ name: string; monthly_fee_minor: number }>
  outages: Array<{ start: string; end: string }>
  maintenance?: Array<{ start: string; end: string; announced_at: string }>
}

export interface BacktestOut {
  currency: string
  total_minor: number
  notes: string[]
  clients: Array<{
    name: string
    monthly_fee_minor: number
    total_minor: number
    months: Array<{
      year: number
      month: number
      amount_minor: number
      availability_percent: string
      eligible_downtime_seconds: string
      caps_applied: string[]
      incidents_counted: number
      incidents_excluded: number
    }>
  }>
}

// Marketplace policies
export type FactValue = number | boolean | string
export type AdjustmentDecision = 'adjust' | 'no_charge' | 'no_rule' | 'needs_review'
export type AdjustmentStatus = 'needs_review' | 'pending_approval' | 'approved' | 'rejected' | 'not_required'

export interface PolicyVersionOut {
  id: string
  version: number
  status: RuleVersionStatus
  effective_from: string
  terms: Record<string, unknown> & { currency?: string; rules?: Array<Record<string, unknown>> }
  approved_by: string | null
  approved_at: string | null
}

export interface PolicyOut {
  id: string
  name: string
  versions: PolicyVersionOut[]
}

export interface SimulateOut {
  decision: AdjustmentDecision
  rule_id: string | null
  legs: Array<{ payer: string; payee: string; amount_minor: number; label: string }>
  net: Record<string, number>
  total_minor: number
  missing: string[]
  explanation: string[]
}

export interface AdjustmentLegOut {
  payer_role: string
  payer_ref: string | null
  payee_role: string
  payee_ref: string | null
  amount_minor: number
  currency: string
  label: string
}

export interface AdjustmentOut {
  id: string
  event_id: string
  policy_version_id: string | null
  decision: AdjustmentDecision
  rule_id: string | null
  currency: string
  total_minor: number
  status: AdjustmentStatus
  snapshot: { explanation?: string[]; missing?: string[]; net?: Record<string, number>; facts?: Record<string, FactValue>; auto_approved?: boolean }
  decided_by: string | null
  decided_at: string | null
  created_at: string
  legs: AdjustmentLegOut[]
}

export interface MarketplaceEventOut {
  id: string
  policy_id: string
  external_id: string
  event_type: string
  occurred_at: string
  facts: Record<string, FactValue>
  parties: Record<string, string>
  evidence: unknown[]
  created_at: string
  adjustment: AdjustmentOut | null
}

export interface MarketplaceEventIn {
  policy_id: string
  external_id: string
  event_type: string
  occurred_at: string
  facts: Record<string, FactValue>
  parties: Record<string, string>
}

export interface ReportSummary {
  currency: string
  generated_at: string
  headline: {
    cost_this_month_minor: number
    cost_last_month_minor: number
    clients_affected_this_month: number
    revenue_at_risk_minor: number
    monthly_revenue_minor: number
  }
  monthly: Array<{ month: string; sla_minor: number; goodwill_minor: number }>
  services: Array<{
    service_id: string
    name: string
    availability_percent: number
    downtime_minutes: number
    commitment_percent: number | null
    open_incident: boolean
  }>
  clients: Array<{ customer_id: string; name: string; sla_minor: number; goodwill_minor: number; annual_revenue_minor: number }>
  attention: {
    credits_pending: number
    credits_pending_minor: number
    adjustments_needing_review: number
    adjustments_pending: number
    alerts_failed: number
    settlements_failed: number
    open_incidents: number
  }
}
