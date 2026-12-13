import { apiRequest } from './client'
import type {
  AuditOut,
  BatchOut,
  ContractOut,
  CreditDetail,
  CreditOut,
  CreditStatus,
  CustomerCreateIn,
  CustomerOut,
  EndpointCreateIn,
  EndpointOut,
  EvaluationOut,
  ExtractionOut,
  IncidentCreateIn,
  IncidentDetail,
  IncidentOut,
  IncidentStatus,
  IntegrationOut,
  MaintenanceIn,
  MaintenanceOut,
  NotificationOut,
  PortalCredit,
  PortalInvoicesOut,
  PortalService,
  ProbeRunResult,
  ReconcileOut,
  RuleCreateIn,
  RuleOut,
  RuleVersionCreateIn,
  RuleVersionOut,
  ServiceCreateIn,
  ServiceHealthOut,
  ServiceOut,
  SettleOut,
  StripeConnectIn,
  SubscriptionCreateIn,
  SubscriptionOut,
  TokenResponse,
  UserCreateIn,
  UserOut,
  AdjustmentOut,
  AlertWebhookOut,
  BacktestIn,
  BacktestOut,
  ClientAlertOut,
  FactValue,
  ImpactOut,
  MarketplaceEventIn,
  MarketplaceEventOut,
  PaymentOut,
  PolicyOut,
  PolicyVersionOut,
  PortalAlert,
  ReportSummary,
  SettingsOut,
  SimulateOut,
} from './types'

export const api = {
  health: () => apiRequest<{ status: string }>('/health', { skipAuth: true }),

  // Auth & Users
  login: (email: string, password: string) =>
    apiRequest<TokenResponse>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuth: true,
    }),

  me: () => apiRequest<UserOut>('/api/auth/me'),

  createUser: (payload: UserCreateIn) =>
    apiRequest<UserOut>('/api/users', { method: 'POST', body: payload }),

  // Customers & Subscriptions
  listCustomers: () => apiRequest<CustomerOut[]>('/api/customers'),

  createCustomer: (payload: CustomerCreateIn) =>
    apiRequest<CustomerOut>('/api/customers', { method: 'POST', body: payload }),

  listSubscriptions: (customerId?: string) => {
    const qs = customerId ? `?customer_id=${encodeURIComponent(customerId)}` : ''
    return apiRequest<SubscriptionOut[]>(`/api/subscriptions${qs}`)
  },

  createSubscription: (payload: SubscriptionCreateIn) =>
    apiRequest<SubscriptionOut>('/api/subscriptions', { method: 'POST', body: payload }),

  // Services, External Endpoints & Maintenance
  listServices: () => apiRequest<ServiceOut[]>('/api/services'),

  getService: (serviceId: string) => apiRequest<ServiceOut>(`/api/services/${serviceId}`),

  createService: (payload: ServiceCreateIn) =>
    apiRequest<ServiceOut>('/api/services', { method: 'POST', body: payload }),

  createEndpoint: (serviceId: string, payload: EndpointCreateIn) =>
    apiRequest<EndpointOut>(`/api/services/${serviceId}/endpoints`, {
      method: 'POST',
      body: payload,
    }),

  probeService: (serviceId: string) =>
    apiRequest<ProbeRunResult[]>(`/api/services/${serviceId}/probe`, { method: 'POST' }),

  getServiceHealth: (serviceId: string) =>
    apiRequest<ServiceHealthOut>(`/api/services/${serviceId}/health`),

  listMaintenance: (serviceId: string) =>
    apiRequest<MaintenanceOut[]>(`/api/services/${serviceId}/maintenance`),

  createMaintenance: (serviceId: string, payload: MaintenanceIn) =>
    apiRequest<MaintenanceOut>(`/api/services/${serviceId}/maintenance`, {
      method: 'POST',
      body: payload,
    }),

  // Incidents
  listIncidents: (params?: { serviceId?: string; status?: IncidentStatus; limit?: number }) => {
    const search = new URLSearchParams()
    if (params?.serviceId) search.set('service_id', params.serviceId)
    if (params?.status) search.set('status', params.status)
    if (params?.limit) search.set('limit', String(params.limit))
    const qs = search.toString() ? `?${search.toString()}` : ''
    return apiRequest<IncidentOut[]>(`/api/incidents${qs}`)
  },

  getIncident: (incidentId: string) => apiRequest<IncidentDetail>(`/api/incidents/${incidentId}`),

  reportIncident: (payload: IncidentCreateIn) =>
    apiRequest<IncidentDetail>('/api/incidents', { method: 'POST', body: payload }),

  verifyIncident: (incidentId: string, decision: 'confirm' | 'dismiss', note: string) =>
    apiRequest<IncidentDetail>(`/api/incidents/${incidentId}/verify`, {
      method: 'POST',
      body: { decision, note },
    }),

  resolveIncident: (incidentId: string, payload: { ended_at?: string | null; note: string }) =>
    apiRequest<IncidentDetail>(`/api/incidents/${incidentId}/resolve`, {
      method: 'POST',
      body: payload,
    }),

  // Contracts & SLA Extraction
  listContracts: () => apiRequest<ContractOut[]>('/api/contracts'),

  uploadContract: (params: {
    title: string
    serviceId: string
    customerId?: string | null
    contractId?: string | null
    file?: File | null
  }) => {
    const formData = new FormData()
    formData.append('title', params.title)
    formData.append('service_id', params.serviceId)
    if (params.customerId) formData.append('customer_id', params.customerId)
    if (params.contractId) formData.append('contract_id', params.contractId)
    if (params.file) formData.append('file', params.file)
    return apiRequest<ContractOut>('/api/contracts', { method: 'POST', formData })
  },

  extractContract: (contractId: string) =>
    apiRequest<ExtractionOut>(`/api/contracts/${contractId}/extract`, { method: 'POST' }),

  getExtraction: (contractId: string) =>
    apiRequest<ExtractionOut>(`/api/contracts/${contractId}/extraction`),

  // SLA Rules
  listSlaRules: (serviceId?: string) => {
    const qs = serviceId ? `?service_id=${encodeURIComponent(serviceId)}` : ''
    return apiRequest<RuleOut[]>(`/api/sla-rules${qs}`)
  },

  createSlaRule: (payload: RuleCreateIn) =>
    apiRequest<RuleOut>('/api/sla-rules', { method: 'POST', body: payload }),

  createSlaRuleVersion: (ruleId: string, payload: RuleVersionCreateIn) =>
    apiRequest<RuleVersionOut>(`/api/sla-rules/${ruleId}/versions`, {
      method: 'POST',
      body: payload,
    }),

  decideSlaRule: (
    ruleId: string,
    payload: { decision: 'approve' | 'reject'; note: string; version_id?: string | null },
  ) =>
    apiRequest<RuleVersionOut>(`/api/sla-rules/${ruleId}/approve`, {
      method: 'POST',
      body: payload,
    }),

  // Credits, Evaluations & Settlements
  listCredits: (params?: { status?: CreditStatus; customerId?: string; limit?: number }) => {
    const search = new URLSearchParams()
    if (params?.status) search.set('status', params.status)
    if (params?.customerId) search.set('customer_id', params.customerId)
    if (params?.limit) search.set('limit', String(params.limit))
    const qs = search.toString() ? `?${search.toString()}` : ''
    return apiRequest<CreditOut[]>(`/api/credits${qs}`)
  },

  getCredit: (creditId: string) => apiRequest<CreditDetail>(`/api/credits/${creditId}`),

  approveCredit: (creditId: string, note: string) =>
    apiRequest<CreditOut>(`/api/credits/${creditId}/approve`, {
      method: 'POST',
      body: { note },
    }),

  rejectCredit: (creditId: string, note: string) =>
    apiRequest<CreditOut>(`/api/credits/${creditId}/reject`, {
      method: 'POST',
      body: { note },
    }),

  claimCredit: (creditId: string) =>
    apiRequest<CreditOut>(`/api/credits/${creditId}/claim`, { method: 'POST' }),

  reverseCredit: (creditId: string, note: string) =>
    apiRequest<CreditOut>(`/api/credits/${creditId}/reverse`, {
      method: 'POST',
      body: { note },
    }),

  settleCredits: (customerId?: string | null) =>
    apiRequest<SettleOut>('/api/credits/settle', {
      method: 'POST',
      body: customerId ? { customer_id: customerId } : {},
    }),

  reconcileCredits: () =>
    apiRequest<ReconcileOut>('/api/credits/reconcile', { method: 'POST' }),

  listSettlements: () => apiRequest<BatchOut[]>('/api/settlements'),

  previewEvaluation: (subscriptionId: string, year: number, month: number) =>
    apiRequest<EvaluationOut>(
      `/api/evaluations/preview?subscription_id=${encodeURIComponent(subscriptionId)}&year=${year}&month=${month}`,
    ),

  runEvaluations: (year: number, month: number) =>
    apiRequest<EvaluationOut[]>('/api/evaluations/run', {
      method: 'POST',
      body: { year, month },
    }),

  // Integrations
  listIntegrations: () => apiRequest<IntegrationOut[]>('/api/integrations'),

  connectStripe: (payload: StripeConnectIn) =>
    apiRequest<IntegrationOut>('/api/integrations/stripe/connect', {
      method: 'POST',
      body: payload,
    }),

  // Activity
  listNotifications: (unread = false) =>
    apiRequest<NotificationOut[]>(`/api/notifications?unread=${unread ? 'true' : 'false'}`),

  markNotificationRead: (notificationId: string) =>
    apiRequest<NotificationOut>(`/api/notifications/${notificationId}/read`, { method: 'POST' }),

  listAuditLogs: (params?: { entityId?: string; limit?: number }) => {
    const search = new URLSearchParams()
    if (params?.entityId) search.set('entity_id', params.entityId)
    if (params?.limit) search.set('limit', String(params.limit))
    const qs = search.toString() ? `?${search.toString()}` : ''
    return apiRequest<AuditOut[]>(`/api/audit-logs${qs}`)
  },

  // Customer Portal
  portalStatus: () => apiRequest<PortalService[]>('/api/portal/status'),

  portalIncidents: () => apiRequest<IncidentOut[]>('/api/portal/incidents'),

  portalCredits: () => apiRequest<PortalCredit[]>('/api/portal/credits'),

  portalInvoices: () => apiRequest<PortalInvoicesOut>('/api/portal/invoices'),

  portalAlerts: () => apiRequest<PortalAlert[]>('/api/portal/alerts'),

  // Trust features
  backtest: (payload: BacktestIn) =>
    apiRequest<BacktestOut>('/api/backtest', { method: 'POST', body: payload, skipAuth: true }),
  getSettings: () => apiRequest<SettingsOut>('/api/settings'),
  updateSettings: (payload: { shadow_mode?: boolean; goodwill_budget?: Record<string, number> }) =>
    apiRequest<SettingsOut>('/api/settings', { method: 'PUT', body: payload }),

  // Client alerts and incident follow-up
  listAlerts: (params?: { incidentId?: string; customerId?: string }) => {
    const search = new URLSearchParams()
    if (params?.incidentId) search.set('incident_id', params.incidentId)
    if (params?.customerId) search.set('customer_id', params.customerId)
    const qs = search.toString() ? `?${search.toString()}` : ''
    return apiRequest<ClientAlertOut[]>(`/api/alerts${qs}`)
  },
  setAlertWebhook: (customerId: string, url: string | null) =>
    apiRequest<AlertWebhookOut>(`/api/customers/${customerId}/alert-webhook`, { method: 'PUT', body: { url } }),
  setClientMessage: (incidentId: string, message: string) =>
    apiRequest<IncidentDetail>(`/api/incidents/${incidentId}/client-message`, { method: 'POST', body: { message } }),
  incidentImpact: (incidentId: string) => apiRequest<ImpactOut>(`/api/incidents/${incidentId}/impact`),
  createGoodwill: (payload: { subscription_id: string; incident_id?: string | null; amount_minor: number; note: string; idempotency_key?: string }) =>
    apiRequest<CreditOut>('/api/goodwill', { method: 'POST', body: payload }),
  reportSummary: () => apiRequest<ReportSummary>('/api/reports/summary?months=6'),
  listPayments: () => apiRequest<PaymentOut[]>('/api/payments'),

  // Marketplace policies
  simulatePolicy: (payload: { terms: unknown; event_type: string; facts: Record<string, FactValue>; parties: string[] }) =>
    apiRequest<SimulateOut>('/api/policies/simulate', { method: 'POST', body: payload, skipAuth: true }),
  listPolicies: () => apiRequest<PolicyOut[]>('/api/policies'),
  createPolicy: (payload: { name: string; terms: unknown; effective_from: string }) =>
    apiRequest<PolicyOut>('/api/policies', { method: 'POST', body: payload }),
  createPolicyVersion: (policyId: string, payload: { terms: unknown; effective_from: string }) =>
    apiRequest<PolicyVersionOut>(`/api/policies/${policyId}/versions`, { method: 'POST', body: payload }),
  decidePolicy: (policyId: string, payload: { decision: 'approve' | 'reject'; note: string; version_id?: string }) =>
    apiRequest<PolicyVersionOut>(`/api/policies/${policyId}/approve`, { method: 'POST', body: payload }),
  listEvents: () => apiRequest<MarketplaceEventOut[]>('/api/events'),
  recordEvent: (payload: MarketplaceEventIn) =>
    apiRequest<MarketplaceEventOut>('/api/events', { method: 'POST', body: payload }),
  addEventFacts: (eventId: string, facts: Record<string, FactValue>) =>
    apiRequest<AdjustmentOut>(`/api/events/${eventId}/facts`, { method: 'POST', body: { facts } }),
  approveAdjustment: (id: string, note: string) =>
    apiRequest<AdjustmentOut>(`/api/adjustments/${id}/approve`, { method: 'POST', body: { note } }),
  rejectAdjustment: (id: string, note: string) =>
    apiRequest<AdjustmentOut>(`/api/adjustments/${id}/reject`, { method: 'POST', body: { note } }),
}
