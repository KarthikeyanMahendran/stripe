# BreachBack Frontend (`React + Vite + TypeScript`)

User-facing application for BreachBack's Provider Admin Console and Customer Portal, wired directly to the FastAPI backend (`backend/`).

## Prerequisites

- Node.js 20+ and npm
- Running BreachBack FastAPI backend (`http://127.0.0.1:8000` by default)

## Local Setup

```sh
cd frontend
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api/*` and `/health` to `VITE_API_PROXY_TARGET` (`http://127.0.0.1:8000`).

## Scripts

- `npm run dev` — Start Vite dev server
- `npm run lint` — Run `oxlint`
- `npm run build` — Run TypeScript project check (`tsc -b`) and build `dist/`
- `npm run preview` — Preview production bundle locally

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `VITE_API_BASE_URL` | `""` | Leave blank to use the Vite dev proxy; set to API origin for standalone static hosting |
| `VITE_API_PROXY_TARGET` | `http://127.0.0.1:8000` | Proxy target for `/api` and `/health` in `npm run dev` |
| `VITE_HIGH_VALUE_MINOR` | `100000` | Matches backend `HIGH_VALUE_MINOR` so finance users see admin-only approval limits |

## Routes & Roles

- `/login` — Email/password login (`POST /api/auth/login`)
- `/admin/*` — Provider Console (`admin`, `finance`, `viewer`):
  - `/admin` — Overview (health, uptime/SLA preview, open incidents, credits, financial exposure, Stripe sync health)
  - `/admin/services` & `/admin/services/:id` — External service & endpoint onboarding, backend probe trigger, probe history, maintenance windows, customers & subscriptions
  - `/admin/contracts` — Contract upload (PDF/DOCX/TXT), extraction field review & ambiguity flags, SLA rule builder & approval workflow
  - `/admin/incidents` & `/admin/incidents/:id` — Incident progression (`detected → verifying → confirmed → resolved → evaluated`), timeline, probe evidence, exclusions
  - `/admin/credits` — Credit ledger filters, calculation breakdown, approval/rejection/claim/reversal, settlement batches & period evaluations
  - `/admin/billing` — Stripe Sandbox connection, invoice adjustments, reconciliation, user provisioning (Metronome displayed only when confirmed enabled by backend)
  - `/admin/audit` — Immutable audit log viewer
- `/portal/*` — Read-Only Customer Portal (`customer`):
  - `/portal` — Service status, SLA targets, notifications for confirmed outages & applied credits, approved balance
  - `/portal/incidents` — Incident history (`detected → under review → approved → applied`)
  - `/portal/credits` — Accumulated approved credit balance vs pending estimates, calculation explanation, non-cash-refund notice
  - `/portal/invoices` — Stripe invoice summary, applied SLA credits, remaining balances
