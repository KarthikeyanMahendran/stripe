# BreachBack

Turns approved SLA terms into invoice credits: monitor, verify the outage, calculate, approve, settle in Stripe.

- `backend/` FastAPI, SQLAlchemy, PostgreSQL (Supabase)
- `frontend/` React + Vite + TypeScript + Tailwind CSS (Provider Console & Customer Portal)
- `docs/API.md` frontend integration guide, `docs/openapi.json` full schema
- `docs/MARKETPLACE.md` marketplace adjustments: research, decision and what is built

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

With all four running, `uv run python -m scripts.demo_flow` runs the demo story: backtest, shadow mode, an outage with a
signed client alert, the impact view, then SLA credit and goodwill settled on a sandbox invoice.

## Frontend (`frontend/`)

```sh
cd frontend
cp .env.example .env    # optional; Vite proxies /api to http://127.0.0.1:8000 by default
npm install
npm run dev             # starts UI on http://localhost:5173
```

Production build check:

```sh
cd frontend
npm run lint
npm run build
```

### Frontend Environment Variables

| Name | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | `""` (empty) | Optional explicit backend origin; leave blank to use Vite's `/api` proxy |
| `VITE_API_PROXY_TARGET` | `http://127.0.0.1:8000` | Backend target for Vite dev server proxy (`/api` and `/health`) |
| `VITE_HIGH_VALUE_MINOR` | `100000` | UI hint matching backend `HIGH_VALUE_MINOR` for finance vs admin credit approvals |

### External-Endpoint Demo Workflow (UI + Backend)

1. Start the backend API (`:8000`), probe worker (`app.worker`), Stripe CLI listener, and your **external test service** (hosted independently outside BreachBack, e.g. `demo_target` on `:9100` with `ALLOW_PRIVATE_PROBE_TARGETS=true`, or an external public health URL).
2. Open `http://localhost:5173` and sign in as `admin@demo.example.com` (using `SEED_PASSWORD` from `.env`).
3. In **Services & Probes**, verify the external service health endpoint is registered and showing `healthy` (use **Test Endpoint Probe** to run an immediate backend probe).
4. In **Contracts & SLA**, upload a PDF/DOCX/TXT SLA contract or inspect the approved SLA rule for the test customer.
5. Trigger downtime **outside BreachBack** on the external service infrastructure; BreachBack's worker detects the failed health probes and creates an incident (`detected → verifying → confirmed`).
6. Recover the external service outside BreachBack; the worker marks the incident `resolved → evaluated`, and the backend generates a `pending_approval` credit entry.
7. In **Credits & Ledger**, review the deterministic calculation snapshot and approve the credit (as `admin` or `finance`), then run **Settle Approved Credits** to aggregate microcredits into a Stripe Sandbox invoice adjustment.
8. Sign in as `customer@demo.example.com` to view the read-only **Customer Portal**: service status, incident history, calculation explanation, accumulated approved balance, and Stripe invoice summary.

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
- Founders can backtest with no account and run in shadow mode before any money moves or clients are told.
- Clients never see internal incident notes. Goodwill is separate from contract credit and never clawed back.
- BreachBack's ledger is the only compensation balance. Metronome is not used.

## Limits

- Monthly measurement periods only; annual caps use the calendar year.
- Public holidays are the dates listed in the rule; there is no holiday calendar.
- Cash refunds are not automated (`remedy: refund` is skipped at settlement).
- Stripe does not expire a credit once applied.
- No Metronome adapter, BreachBack usage billing, login rate limiting or password reset.
- Probes come from one worker location. Private-address blocking does not cover DNS rebinding.
