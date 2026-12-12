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
| Portal | `GET /api/portal/status`, `incidents`, `credits`, `invoices` |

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

## Demo data

Provider "Demo Provider"; users `admin@`, `finance@`, `viewer@`, `customer@demo.example.com`; customer "Acme Demo Ltd"; services "Demo API" (per-minute) and "Demo Billing" (monthly threshold). All rates are made up.

## Not implemented

- `POST /api/integrations/metronome/connect` returns 501; there is no Metronome webhook.
- No update or delete endpoints for services, endpoints, customers or subscriptions.
- No list pagination beyond `limit`.
- No automated cash refunds or usage billing for BreachBack's own fees.
