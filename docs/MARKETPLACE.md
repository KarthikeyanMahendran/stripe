# Marketplace adjustments

BreachBack's second use: deciding who bears the cost when a marketplace event goes wrong
(a cancellation, a no-show, a wrong fare), by an approved policy, with every result explained.

## What we learned from existing platforms

| Platform | How it works today | What it means for us |
|---|---|---|
| Uber | Cancellation fee pays the driver for time spent; waived if the driver is 5+ min late or not moving; no-show fee grows with waiting; Uber takes its fee from it; amounts vary by city and product | Rules are ordered conditions on facts (minutes, lateness, distance) with caps. Policies must be versioned per market |
| India, MV Aggregator Guidelines 2025 | 10% of fare, max ₹100, for cancelling without a valid reason, for drivers and riders alike; valid reasons listed in the app; fee split between driver and aggregator | Same rule for both sides; the fee splits between parties, so adjustments need several legs; the rules shown must be the rules applied |
| DoorDash | Merchant pays for its own errors (25–100% of item price, taken from payouts, disputable); DoorDash absorbs delivery problems | Three or more parties; the platform itself is often the payer; fault decides who pays |
| Stripe Connect | Refunds come from the platform balance; reversing a driver's transfer is a separate step and fails if their balance is short | Deciding who pays and moving the money are separate steps; settlement must handle failure |

## Debate

**For:** the same engine as SLA credits (event, approved policy, evidence, explanation), a regulated
and growing market, and a fairness problem both sides feel.
**Against:** large platforms build this in-house, so buyers are smaller marketplaces. We cannot verify
GPS or timestamps; the platform supplies the evidence. Multi-party payouts are harder than invoice credits.
**Decision:** build the decision engine now; leave money movement (Stripe Connect) for later.

## What is built

- **Policy** of ordered rules per event: conditions on facts, then legs (`payer` pays `payee` an amount).
  Amounts: fixed, percent of a fact (with cap and floor), or the difference of two facts. First match wins.
- **Balanced by design:** every leg moves money between two parties, so the net for all parties is zero.
- **No guessing:** a missing or wrongly typed fact, or a missing party, sends the event to review. It never
  falls through to the next rule, so a rider is never charged because the late-driver fact was absent.
- **Versioned and approved:** an event uses the version in force when it happened; a new version cannot be
  approved over events already evaluated.
- **Approval:** a person approves each adjustment, unless the approved policy sets `auto_approve_max_minor`
  and the total is within it. Decided adjustments and their legs cannot be edited.
- **Try first:** `POST /api/policies/simulate` needs no account and stores nothing.

The pasted example (₹300 booking, rider pays ₹0, driver gets ₹40) is a rule where the platform pays the
driver for time spent. It is in `backend/tests/test_policy_engine.py` with other illustrative rules.
None of the figures are real platform terms.

## Not built yet

- Settlement through Stripe Connect (charge or refund the rider, transfer to the driver, reverse transfers).
- Disputes by riders or drivers, and evidence checks beyond what the platform sends.
- Screens for policies, events and adjustments.

## Sources

- [Uber: cancellation and wait time fees (HK)](https://www.uber.com/en-HK/blog/cancellation-fee-and-wait-time-fee)
- [Uber help: review cancellation fee](https://help.uber.com/h/6bec690f-ee35-40ba-96ee-c38a8ae796e0)
- [MoRTH: Motor Vehicle Aggregator Guidelines 2025](https://morth.gov.in/sites/default/files/circulars_document/MV-Aggregators-Guidelines-2025%20-%20English%20and%20Hindi.pdf)
- [Business Standard on the 2025 guidelines](https://www.business-standard.com/india-news/cab-aggregators-surge-pricing-rapido-uber-ola-125070200228_1.html)
- [DoorDash: error charges and disputes](https://merchants.doordash.com/en-au/learning-center/doordash-merchant-refund)
- [Stripe: refunds and disputes on Connect](https://docs.stripe.com/connect/marketplace/tasks/refunds-disputes)
- [Stripe: separate charges and transfers](https://docs.stripe.com/docs/connect/separate-charges-and-transfers)
