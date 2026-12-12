# BreachBack

Turns approved SLA terms into invoice credits: monitor, verify the outage, calculate, approve, settle in Stripe.

- `backend/` FastAPI, SQLAlchemy, PostgreSQL (Supabase)
- `docs/API.md` frontend integration guide, `docs/openapi.json` full schema

## Setup

Needs [uv](https://docs.astral.sh/uv/), PostgreSQL client tools (`initdb`, `pg_ctl`, for tests) and the Stripe CLI (for local webhooks).

```sh
cp .env.example .env        # fill in values
cd backend
uv sync
uv run alembic upgrade head # creates the `breachback` schema
uv run python -m app.seed   # demo data; password lands in .env
```

Percent-encode symbols in the database password (`@` is `%40`). Use Supabase's **session pooler** string.

## Run

```sh
cd backend
uv run uvicorn app.main:app --reload --port 8000       # API, docs at /docs
uv run uvicorn scripts.demo_target:app --port 9100     # fake service to switch off
uv run python -m app.worker                            # probes, retries, reconciliation
stripe listen --forward-to 127.0.0.1:8000/api/webhooks/stripe \
  --events invoice.finalized,invoice.paid,invoice.voided,credit_note.created,credit_note.voided,invoiceitem.deleted
```

Start the fake service before the worker, or the worker records a real outage for it.

With all four running, `uv run python -m scripts.demo_flow` creates a sandbox invoice, causes an outage, approves the credit and settles it.

## Environment

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `JWT_SECRET`, `ENCRYPTION_KEY` | Sessions, and encryption of stored credentials |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Sandbox only; live keys are refused by the connect API |
| `ANTHROPIC_API_KEY`, `EXTRACTION_MODEL` | Contract extraction |
| `CORS_ORIGINS` | Allowed frontend origins |
| `HIGH_VALUE_MINOR` | Above this amount only an admin can approve |
| `ALLOW_PRIVATE_PROBE_TARGETS` | `true` only for local demos |
| `MONITOR_CONTROL_URL` | Checked before blaming a target for a network error |

## Tests

```sh
cd backend && uv run pytest
```

Tests start a throwaway local Postgres and fake Stripe. They never touch `DATABASE_URL`.

## Migrations

```sh
uv run python -m scripts.new_migration "describe change"
uv run alembic upgrade head
```

## Rules the code enforces

- Money is integer minor units. Ledger amounts, approved rules and audit logs cannot be updated (database triggers).
- A rule version applies from the first of a month and cannot be approved over already-credited periods.
- Threshold credits are created after the month closes; per-minute credits when an outage resolves.
- Recalculation adds only the difference, so re-running never double-credits.
- Every credit needs human approval. Extraction only proposes.
- BreachBack's ledger is the only compensation balance. Metronome is not used.

## Limits

- Monthly measurement periods only; annual caps use the calendar year.
- Public holidays are the dates listed in the rule; there is no holiday calendar.
- Cash refunds are not automated (`remedy: refund` is skipped at settlement).
- Stripe does not expire a credit once applied.
- No Metronome adapter, BreachBack usage billing, login rate limiting or password reset.
- Probes come from one worker location. Private-address blocking does not cover DNS rebinding.
