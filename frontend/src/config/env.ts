const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''
const rawHighValue = Number(import.meta.env.VITE_HIGH_VALUE_MINOR ?? 100000)

export const env = {
  apiBaseUrl: rawBaseUrl.replace(/\/+$/, ''),
  highValueMinor: Number.isFinite(rawHighValue) && rawHighValue > 0 ? rawHighValue : 100000,
} as const
