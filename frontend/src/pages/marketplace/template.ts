import type { FactValue } from '../../api/types'

/** Illustrative ride-hailing policy. Figures are examples, not any platform's real terms. */
export const RIDE_POLICY = {
  currency: 'inr',
  auto_approve_max_minor: 5000,
  rules: [
    { id: 'free_window_driver_moving', event: 'rider_cancelled', description: 'Rider cancels within 3 minutes, but the driver already drove: the platform pays the driver for their time',
      when: [{ fact: 'minutes_since_accept', op: 'lte', value: 3 }, { fact: 'driver_km_driven', op: 'gte', value: 1 }],
      legs: [{ payer: 'platform', payee: 'driver', label: 'Time compensation', amount: { type: 'fixed', minor: 4000 } }] },
    { id: 'free_window', event: 'rider_cancelled', description: 'Rider cancels within 3 minutes of acceptance: free',
      when: [{ fact: 'minutes_since_accept', op: 'lte', value: 3 }] },
    { id: 'driver_late', event: 'rider_cancelled', description: 'Driver 5+ minutes late: free for the rider',
      when: [{ fact: 'driver_late_minutes', op: 'gte', value: 5 }] },
    { id: 'late_cancel', event: 'rider_cancelled', description: 'Late cancellation: 10% of fare, at most 100, to the driver',
      legs: [{ payer: 'rider', payee: 'driver', label: 'Cancellation fee', amount: { type: 'percent', percent: '10', of: 'fare_minor', cap_minor: 10000 } }] },
    { id: 'driver_cancel_no_reason', event: 'driver_cancelled', description: 'Driver cancels without a valid reason: 10% of fare, at most 100, to the rider',
      when: [{ fact: 'valid_reason', op: 'eq', value: false }],
      legs: [{ payer: 'driver', payee: 'rider', label: 'Driver cancellation penalty', amount: { type: 'percent', percent: '10', of: 'fare_minor', cap_minor: 10000 } }] },
    { id: 'driver_cancel_valid', event: 'driver_cancelled', description: 'Driver cancels for a valid reason: no one pays' },
    { id: 'no_show', event: 'rider_no_show', description: 'Driver arrived and waited 5+ minutes',
      when: [{ fact: 'driver_wait_minutes', op: 'gte', value: 5 }],
      legs: [{ payer: 'rider', payee: 'driver', label: 'No-show fee', amount: { type: 'fixed', minor: 5000 } }] },
    { id: 'wrong_fare', event: 'fare_incorrect', description: 'Driver was underpaid: the platform pays the shortfall',
      legs: [{ payer: 'platform', payee: 'driver', label: 'Fare correction', amount: { type: 'difference', of: 'correct_fare_minor', minus: 'paid_fare_minor' } }] },
    { id: 'not_completed', event: 'charged_not_completed', description: 'Rider charged for a trip that did not happen: full refund',
      legs: [{ payer: 'platform', payee: 'rider', label: 'Refund', amount: { type: 'percent', percent: '100', of: 'charged_minor' } }] },
  ],
}

export const EXAMPLE_FACTS: Record<string, Record<string, FactValue>> = {
  rider_cancelled: { minutes_since_accept: 2, driver_km_driven: 2, driver_late_minutes: 0, fare_minor: 30000 },
  driver_cancelled: { valid_reason: false, fare_minor: 30000 },
  rider_no_show: { driver_wait_minutes: 7 },
  fare_incorrect: { correct_fare_minor: 32000, paid_fare_minor: 30000 },
  charged_not_completed: { charged_minor: 30000 },
}

/** "12" → 12, "true" → true, anything else stays text. */
export function parseFact(raw: string): FactValue {
  const value = raw.trim()
  if (value === 'true' || value === 'false') return value === 'true'
  if (/^-?\d+$/.test(value)) return Number(value)
  return value
}
