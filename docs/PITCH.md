# BreachBack pitch

**Tell clients first. Make it right fairly. Keep the customer.**

About 4 minutes. Lead with truths the room already agrees with, so they are nodding before the product appears.
Each section has one line to say and one thing to do. All figures are demo data from the Stripe sandbox;
rates and fees are illustrative, not any real contract.

## Run of show

| # | Section | Time | Show |
|---|---|---|---|
| 1 | Truths everyone nods at | 30s | Nothing yet |
| 2 | The real problem | 20s | Nothing yet |
| 3 | What BreachBack is | 10s | Nothing yet |
| 4 | "Why would I trust you with billing?" | 30s | Backtest screen |
| 5 | Live scenario | 1m 30s | Live outage, see below |
| 6 | Why both sides win | 20s | Customer portal |
| 7 | Same engine, marketplaces | 20s | Policies → Simulator |
| 8 | Why Stripe, and close | 15s | Nothing |

Total: about 3m 55s.

## 1. Truths everyone nods at (30s)

> Every SaaS contract promises uptime. Yeah, right?
> When the service goes down, the contract says the customer gets a credit. Right?
> And almost nobody gets it, unless they notice, find the clause, work out the maths and chase it. Right?
> Meanwhile the founder finds out the customer was upset when they cancel.

Pause after each line. Wait for nods.

## 2. The real problem (20s)

> So the SLA protects nobody. The customer doesn't get what they were promised, and the founder still loses the account.
> A client paying ₹2,000 a month who loses ₹30,000 in an outage doesn't care about a ₹200 credit.
> They care that nobody told them, and nobody made it right.

## 3. What BreachBack is (10s)

> BreachBack tells your clients first, makes it right fairly, and puts it on the Stripe invoice automatically.

Say it once, slowly.

## 4. "Why would I trust you with my billing?" (30s)

Say the objection before they do.

> You shouldn't, not on day one. So you don't have to:
> - **Backtest.** Paste your SLA and last month's outages. See what you owed. No account, nothing stored.
> - **Shadow mode.** We watch and calculate. No money moves, no client is told.
> - **Go live** only when our numbers match yours. And nothing reaches an invoice without your approval.

Show the Backtest screen: two past outages, ₹2,500 owed.

## 5. Live scenario: Tuesday, 7:42 PM (1m 30s)

Acme runs a food-delivery app on your client's API and pays ₹5,000 a month. The SLA credits ₹50 per minute
of downtime. Narrate while it runs. Real timings are compressed: confirmation takes about 30 seconds and recovery about 20.

> Tuesday evening, dinner rush. Acme's checkout depends on our client's API.
> Everyone here has lived this night. Yeah, right?

| Time | Do | Say |
|---|---|---|
| 7:42:00 | Run the down command. The API starts failing. | "Checkout is down. Acme's customers are staring at a spinner." |
| 7:42:30 | Three failed checks confirm the outage. | "Thirty seconds, and it's confirmed. Not a guess: three checks in a row." |
| 7:42:31 | Client Alerts screen: signed alert sent. | "Acme hears it from us, before their customers start posting. Their team switches to a backup." |
| 7:43 | Incident → Impact & goodwill. | "Acme, ₹60,000 a year at risk. That's what's really on the line." |
| 7:54 | Run the up command. Two healthy checks. | "Twelve minutes. Recovery confirmed, and Acme gets a 'restored' alert." |
| 7:54 | Credits & Ledger: the new credit. | "₹50 a minute, 12 minutes, ₹600. Nobody had to open a PDF." |
| 7:55 | Approve it; offer ₹500 goodwill from Impact and approve it. | "₹500 goodwill, inside a budget the founder set. No strings attached." |
| Invoice | Settle, then open the Stripe invoice. | "₹5,000 becomes ₹3,900. Two clear lines: SLA credit and goodwill. Done." |

**The contrast: say this slowly.**

| Without BreachBack | With BreachBack |
|---|---|
| Acme finds out from angry customers. | Acme hears it from you in 30 seconds. |
| Emails support the next morning. | Recovery confirmed and announced automatically. |
| A week later someone finds the SLA clause and does the maths in a spreadsheet. | ₹600 credit calculated from the contract, ₹500 goodwill added. |
| They argue about it. Three months later they quietly don't renew. | Both appear on the next invoice as clear lines. |
| **₹60,000 a year lost** | **₹1,100 spent, client kept** |

> Same outage. Outages are inevitable. Losing the customer over one isn't. Yeah, right?

## 6. Why both sides win (20s)

> Products fail when they serve the person paying at the expense of the person using them.
> We built against that: the client sees exactly what the founder sees. Goodwill has no strings.
> And we charge per monitored service, never per outage or per credit. We never profit from your downtime.

Show the customer portal tab.

## 7. Same engine, marketplaces (20s)

> Same Tuesday, ride-hailing. A rider books a ₹300 trip, the driver accepts and drives 2 km.
> The rider cancels inside the free window. Who pays?
> The rider: nothing, it was within policy. The driver: ₹40 for the drive. The platform covers it.
> Two seconds, one rule, the reason on screen. And if the app hadn't sent how far the driver drove,
> it wouldn't guess. It would ask.

Policies screen → Simulator → "rider cancelled" → Simulate. The example facts are already filled in.

## 8. Why Stripe, and close (15s)

> The money already lives in Stripe: invoices, credit notes, webhooks. BreachBack is the missing judgement layer.
> **Measure every breach. Explain every credit. Keep the customer.**

## Before you go on

- [ ] Frontend open at `http://localhost:5173`, signed in as admin. The password is `SEED_PASSWORD` in `.env`.
- [ ] Shadow mode is off (Settings). The goodwill budget is set (₹2,000 a month in demo data).
- [ ] Worker, fake service and Stripe listener running; the service shows healthy.
- [ ] A second tab on the customer portal, signed in as `customer@demo.example.com`.
- [ ] To show ₹5,000 becoming ₹3,900 exactly, make a ₹5,000 draft invoice first. Otherwise read out the numbers on screen.
- [ ] The outage commands are ready:

```sh
curl -X POST http://127.0.0.1:9100/down   # start the outage (7:42)
curl -X POST http://127.0.0.1:9100/up     # end it (7:54)
```

The worker checks every 10 seconds. If the room needs a pause, fill it with the 7:43 Impact screen.

## If they ask

**Isn't this just refunds?**
No. Credits on the next invoice, approved by the founder, with the reason attached. Cash refunds aren't automated.

**What if your monitoring is wrong?**
An outage needs repeated failed checks. If BreachBack's own network is down it isn't counted, and the founder
can dismiss any incident.

**Does AI decide money?**
No. AI only reads the contract and suggests terms. A person approves the rules, and the maths is ordinary
code you can replay.

**Why would a founder pay for this?**
They keep the client. One saved ₹60,000-a-year account pays for a lot of monitoring.

**What isn't built yet?**
- Marketplace payouts through Stripe Connect.
- Rider and driver disputes.
- Checks from more than one location.
