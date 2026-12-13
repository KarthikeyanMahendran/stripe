# Frontend integration guide

Base URL: `http://127.0.0.1:8000`. Full schemas: `openapi.json`, or `/docs` on a running API.

## Auth

`POST /api/auth/login` returns a bearer token (8 hours). Send `Authorization: Bearer <token>`.

```json
{ "email": "admin@demo.example.com", "password": "<SEED_PASSWORD>" }
```
```json
{ "access_token": "...", "token_type": "bearer", "role": "admin" }
```

| Role | Can |
|---|---|
| `admin` | Everything staff can do |
| `finance` | Read, approve and reject credits, settle, run evaluations |
| `viewer` | Read only |
| `customer` | `/api/portal/*` and `/api/auth/me` only |

## Errors

```json
{ "error": { "code": "not_pending", "message": "credit is approved", "details": [] } }
```

401 sign in, 403 role, 404 missing or another provider's, 409 state conflict, 422 invalid, 501 not implemented, 502/503 external service.

## Conventions

- Money: integer minor units (`5000` with `inr` is ₹50.00). Never use floats.
- Times: ISO 8601 with offset. Periods: first day of the month.
- A `pending_approval` credit is an estimate awaiting review, not money received. Show it that way.
- Only `applied` means Stripe has the credit.
- No push channel: poll health, incidents and `/api/notifications`.

## States

| Object | Values |
|---|---|
| Incident | `detected` `verifying` `confirmed` `resolved` `evaluated`, or `dismissed` |
| Credit | `pending_approval` `approved` `applied` `rejected` `superseded` `settlement_failed` `expired` |
| Credit type | `credit` `adjustment` `reversal` (last two are negative or corrective) |
| Settlement | `processing` `applied` `failed` `voided` |
| Rule version | `draft` `approved` `rejected` |
| Endpoint health | `unknown` `healthy` `unhealthy` |
| Credit kind | `sla` (from the contract) or `goodwill` (optional extra) |
| Client alert | `pending` `sent` `failed` `not_configured` (no webhook; portal only) `suppressed` (shadow mode) |

`not_eligible` is not a stored credit: an incident that earns nothing has no credit entry.

## Endpoints

| Area | Endpoints |
|---|---|
| Services | `GET,POST /api/services`, `GET /api/services/{id}`, `POST /api/services/{id}/endpoints`, `POST /api/services/{id}/probe`, `GET /api/services/{id}/health`, `GET,POST /api/services/{id}/maintenance` |
| Incidents | `GET,POST /api/incidents`, `GET /api/incidents/{id}`, `POST .../verify`, `POST .../resolve` |
| Contracts | `GET,POST /api/contracts` (multipart), `POST /api/contracts/{id}/extract`, `GET /api/contracts/{id}/extraction` |
| Rules | `GET,POST /api/sla-rules`, `POST /api/sla-rules/{id}/versions`, `POST /api/sla-rules/{id}/approve` |
| Credits | `GET /api/credits`, `GET /api/credits/{id}`, `GET /api/customers/{id}/credits`, `POST .../approve`, `reject`, `claim`, `reverse` |
| Settlement | `POST /api/credits/settle`, `POST /api/credits/reconcile`, `GET /api/settlements` |
| Evaluations | `GET /api/evaluations/preview`, `POST /api/evaluations/run` |
| Accounts | `GET,POST /api/customers`, `GET,POST /api/subscriptions`, `POST /api/users`, `GET /api/auth/me` |
| Activity | `GET /api/notifications`, `POST /api/notifications/{id}/read`, `GET /api/audit-logs` |
| Integrations | `GET /api/integrations`, `POST /api/integrations/stripe/connect`, `POST /api/webhooks/stripe` |
| Portal | `GET /api/portal/status`, `incidents`, `alerts`, `credits`, `invoices` |
| Backtest | `POST /api/backtest` (no sign-in) |
| Settings | `GET,PUT /api/settings` |
| Client alerts | `PUT /api/customers/{id}/alert-webhook`, `GET /api/alerts`, `POST /api/incidents/{id}/client-message` |
| Impact | `GET /api/incidents/{id}/impact` |
| Goodwill | `POST /api/goodwill`, then approve like any credit; `GET /api/credits?kind=goodwill` |
| Payments | `GET /api/payments` (paid Stripe invoices, recorded from `invoice.paid` webhooks) |
| Marketplace | `POST /api/policies/simulate` (no sign-in), `GET,POST /api/policies`, `POST /api/policies/{id}/versions`, `POST /api/policies/{id}/approve`, `GET,POST /api/events`, `POST /api/events/{id}/facts`, `GET /api/adjustments`, `GET /api/adjustments/{id}`, `POST .../approve`, `reject` |

## Examples

Create a rule (`effective_from` must be the 1st):

```json
POST /api/sla-rules
{
  "service_id": "<uuid>",
  "name": "Standard SLA",
  "effective_from": "2026-12-01",
  "terms": {
    "currency": "inr",
    "timezone": "Asia/Kolkata",
    "uptime_commitment": "99.9",
    "coverage": { "mode": "schedule", "weekly": { "mon": [{ "start": "09:00", "end": "18:00" }] }, "holidays": ["2026-12-25"] },
    "maintenance": { "excluded": true, "min_notice_hours": 48 },
    "threshold": { "tiers": [{ "below": "99.9", "percent": "10" }, { "below": "99", "percent": "25" }] },
    "per_minute": { "rate_minor": "5000", "minute_rounding": "up" },
    "combination": "greater_of",
    "caps": { "monthly_fee_percent": "50" }
  }
}
```

Then `POST /api/sla-rules/{id}/approve` with `{"decision": "approve", "note": "checked against clause 5"}`.

Report an outage from a trusted source:

```json
POST /api/incidents
{ "service_id": "<uuid>", "started_at": "2026-12-01T10:00:00+05:30", "ended_at": "2026-12-01T10:12:00+05:30", "note": "status page" }
```

A credit (`GET /api/credits/{id}` adds `snapshot` and `incident_ids`):

```json
{
  "id": "<uuid>", "entry_type": "credit", "status": "pending_approval",
  "currency": "inr", "amount_minor": 80000, "period_start": "2026-11-01",
  "claim_required": false, "batch_id": null,
  "snapshot": {
    "calculation": { "availability_percent": "99.780092", "eligible_downtime_seconds": "5700", "caps_applied": [], "total_minor": 80000 },
    "delta_minor": 80000, "previously_recorded_minor": 0
  }
}
```

Settlement:

```json
POST /api/credits/settle  {}
{ "batches": [{ "status": "applied", "mechanism": "credit_note", "amount_minor": 50000, "stripe_invoice_id": "in_..." }],
  "skipped": [{ "customer_id": "<uuid>", "currency": "inr", "reason": "customer_has_no_stripe_id" }] }
```

A batch in `processing` is retried automatically; do not settle it again.

Contract upload is `multipart/form-data` with `title`, `service_id`, optional `customer_id`, `contract_id` (amendment) and `file` (PDF, DOCX, TXT, 10 MB). Extraction returns `fields` (value, clause, page, quote, confidence), `proposed_terms`, `missing`, `ambiguities` and `problems`. Prefill the rule form from `proposed_terms` and have a person confirm it.

## Trust and client features

**Backtest** lets a founder try BreachBack before connecting anything. No sign-in, nothing stored. Up to 50 clients,
500 outages, 36 months.

```json
POST /api/backtest
{ "terms": { "currency": "inr", "timezone": "Asia/Kolkata", "per_minute": { "rate_minor": "5000" } },
  "clients": [{ "name": "Acme", "monthly_fee_minor": 500000 }],
  "outages": [{ "start": "2026-11-03T10:00:00+05:30", "end": "2026-11-03T10:12:00+05:30" }],
  "maintenance": [] }
```
```json
{ "currency": "inr", "total_minor": 60000, "notes": ["Nothing was stored.", "..."],
  "clients": [{ "name": "Acme", "total_minor": 60000,
    "months": [{ "year": 2026, "month": 11, "amount_minor": 60000, "availability_percent": "99.972222",
                 "eligible_downtime_seconds": "720", "caps_applied": [], "incidents_counted": 1, "incidents_excluded": 0 }] }] }
```

**Shadow mode** (`PUT /api/settings {"shadow_mode": true}`, admin) monitors and calculates but blocks settlement
(`409 shadow_mode`) and sends no client alerts (they are stored as `suppressed`).

**Client alerts** go out when an incident is confirmed and when it is resolved, once per client per state.
Set a client's webhook with `PUT /api/customers/{id}/alert-webhook {"url": "https://..."}`; the response holds
`signing_secret` once. Send `{"url": null}` to stop. Each delivery is a JSON POST:

```json
{ "id": "<alert uuid>", "created_at": "...", "type": "incident.confirmed", "incident_id": "<uuid>",
  "service": "Demo API", "started_at": "...", "ended_at": null, "message": "We have confirmed a disruption..." }
```

Verify the `breachback-signature: t=<unix>,v1=<hex>` header: HMAC-SHA256 of `"<t>.<raw body>"` with the secret.
Non-2xx replies are retried with backoff, up to 8 attempts. Clients without a webhook still see alerts in the portal.

The message is the incident's `client_message`, or a default. Set it with `client_message` on report, verify and
resolve, or `POST /api/incidents/{id}/client-message`. The internal `summary` is never shown to clients;
`/api/portal/incidents` returns the client message in `summary`.

**Impact** (`GET /api/incidents/{id}/impact`) lists each affected client with yearly revenue, the month's
estimated credit so far (all incidents that month), SLA credit and goodwill linked to this incident, and alert status,
plus totals per currency.

**Goodwill** is optional credit beyond the contract:

```json
POST /api/goodwill
{ "subscription_id": "<uuid>", "incident_id": "<uuid>", "amount_minor": 50000, "note": "Sorry for the disruption",
  "idempotency_key": "optional, makes retries safe" }
```

It needs a monthly budget for the currency (`PUT /api/settings {"goodwill_budget": {"inr": 200000}}`), else
`409 no_goodwill_budget`; going over gives `409 goodwill_budget_exceeded`. It is created `pending_approval`, has
`kind: "goodwill"` and `rule_version_id: null`, never counts toward contract caps, is not touched by recalculation,
and settles as a separate invoice line labelled "Goodwill credit".

## Marketplace adjustments

See `MARKETPLACE.md` for the model. Send an event (admin); a repeat `external_id` returns the original:

```json
POST /api/events
{ "policy_id": "<uuid>", "external_id": "trip-1001", "event_type": "rider_cancelled",
  "occurred_at": "2026-12-13T10:00:00+05:30",
  "facts": { "minutes_since_accept": 8, "driver_late_minutes": 0, "fare_minor": 30000 },
  "parties": { "rider": "rider_42", "driver": "driver_7" } }
```

The response includes `adjustment`: `decision` (`adjust` `no_charge` `no_rule` `needs_review`), `status`
(`needs_review` `pending_approval` `approved` `rejected` `not_required`), `snapshot.explanation`, `snapshot.net`
(sums to zero) and `legs` (`payer_role`, `payer_ref`, `payee_role`, `payee_ref`, `amount_minor`, `label`).
For `needs_review`, `snapshot.missing` names the facts to send with `POST /api/events/{id}/facts`; facts already
recorded cannot change. Adjustments are decisions only: no money moves yet.

## Demo data

Provider "Demo Provider" (goodwill budget ₹2,000/month on fresh seeds); users `admin@`, `finance@`, `viewer@`, `customer@demo.example.com`; customer "Acme Demo Ltd"; services "Demo API" (per-minute) and "Demo Billing" (monthly threshold). All rates are made up.

## Not implemented

- `POST /api/integrations/metronome/connect` returns 501; there is no Metronome webhook.
- No update or delete endpoints for services, endpoints, customers or subscriptions.
- No list pagination beyond `limit`.
- No automated cash refunds or usage billing for BreachBack's own fees.
