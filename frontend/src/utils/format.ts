import type { CreditStatus, IncidentStatus } from '../api/types'

const CURRENCY_DECIMALS_CACHE = new Map<string, number>()

export function getCurrencyFractionDigits(currency: string): number {
  const code = (currency || 'usd').toUpperCase()
  const cached = CURRENCY_DECIMALS_CACHE.get(code)
  if (cached !== undefined) return cached
  try {
    const digits = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
    }).resolvedOptions().maximumFractionDigits ?? 2
    CURRENCY_DECIMALS_CACHE.set(code, digits)
    return digits
  } catch {
    return 2
  }
}

/**
 * Formats integer minor units without floating-point arithmetic.
 * E.g. (5000, 'inr') -> '₹50.00'
 */
export function formatMinorCurrency(amountMinor: number | null | undefined, currency = 'usd'): string {
  if (amountMinor === null || amountMinor === undefined || !Number.isFinite(amountMinor)) {
    return '—'
  }
  const code = currency.toUpperCase()
  const locale = code === 'INR' ? 'en-IN' : 'en-US'
  const digits = getCurrencyFractionDigits(code)
  const intAmount = Math.trunc(amountMinor)
  const sign = intAmount < 0 ? '-' : ''
  const abs = Math.abs(intAmount)

  let symbol = `${code} `
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0)
    const currPart = parts.find((p) => p.type === 'currency')
    if (currPart?.value) {
      symbol = currPart.value
    }
  } catch {
    // Fallback to ISO code prefix
  }

  if (digits === 0) {
    const formattedWhole = new Intl.NumberFormat(locale).format(abs)
    return `${sign}${symbol}${formattedWhole}`
  }

  const divisor = 10 ** digits
  const whole = Math.floor(abs / divisor)
  const frac = String(abs % divisor).padStart(digits, '0')
  const formattedWhole = new Intl.NumberFormat(locale).format(whole)
  return `${sign}${symbol}${formattedWhole}.${frac}`
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  })
}

export function formatMonthLabel(periodStart: string | null | undefined): string {
  if (!periodStart) return '—'
  const [y, m] = periodStart.split('-').map(Number)
  if (!y || !m) return periodStart
  const d = new Date(Date.UTC(y, m - 1, 1))
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', timeZone: 'UTC' })
}

export function formatDurationSeconds(totalSeconds: number | string | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined) return '—'
  const secNum = typeof totalSeconds === 'string' ? Number(totalSeconds) : totalSeconds
  if (!Number.isFinite(secNum)) return String(totalSeconds)
  const sec = Math.max(0, Math.round(secNum))
  if (sec < 60) return `${sec}s`
  const hrs = Math.floor(sec / 3600)
  const mins = Math.floor((sec % 3600) / 60)
  const rem = sec % 60
  if (hrs > 0) return `${hrs}h ${mins}m ${rem}s`
  return `${mins}m ${rem}s`
}

export function formatElapsedBetween(startIso: string, endIso: string | null): string {
  const start = new Date(startIso).getTime()
  const end = endIso ? new Date(endIso).getTime() : Date.now()
  if (Number.isNaN(start) || Number.isNaN(end)) return '—'
  const seconds = Math.max(0, Math.floor((end - start) / 1000))
  return `${formatDurationSeconds(seconds)}${endIso ? '' : ' (ongoing)'}`
}

export type CustomerPortalStage = 'detected' | 'under_review' | 'approved' | 'applied' | 'rejected' | 'other'

export function mapIncidentStatusForCustomer(status: IncidentStatus): {
  stage: CustomerPortalStage
  label: string
} {
  switch (status) {
    case 'detected':
    case 'verifying':
      return { stage: 'detected', label: 'detected' }
    case 'confirmed':
    case 'resolved':
      return { stage: 'under_review', label: 'under review' }
    case 'evaluated':
      return { stage: 'approved', label: 'evaluated' }
    case 'dismissed':
      return { stage: 'other', label: 'dismissed' }
  }
}

export function mapCreditStatusForCustomer(status: CreditStatus): {
  stage: CustomerPortalStage
  label: string
} {
  switch (status) {
    case 'pending_approval':
      return { stage: 'under_review', label: 'under review' }
    case 'approved':
      return { stage: 'approved', label: 'approved' }
    case 'applied':
      return { stage: 'applied', label: 'applied' }
    case 'rejected':
      return { stage: 'rejected', label: 'rejected' }
    case 'settlement_failed':
      return { stage: 'approved', label: 'approved (settlement retry queued)' }
    case 'expired':
      return { stage: 'other', label: 'expired' }
    case 'superseded':
      return { stage: 'other', label: 'superseded' }
  }
}

export function humanizeSnake(value: string): string {
  return value.replace(/_/g, ' ')
}

export function shortId(id: string | null | undefined): string {
  if (!id) return '—'
  return id.length > 10 ? `${id.slice(0, 8)}…` : id
}

/** Parses a major-unit string like "1,250.50" into integer minor units without floats. */
export function parseMajorToMinor(input: string, currency = 'inr'): number | null {
  const clean = input.replace(/[,\s]/g, '')
  const digits = getCurrencyFractionDigits(currency)
  const match = /^(\d+)(?:\.(\d+))?$/.exec(clean)
  if (!match) return null
  const fraction = match[2] ?? ''
  if (fraction.length > digits) return null
  return Number(match[1]) * 10 ** digits + Number(fraction.padEnd(digits, '0') || '0')
}

export function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
