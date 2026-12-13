import type { ApiErrorDetail, ApiErrorPayload } from './types'
import { env } from '../config/env'

const TOKEN_KEY = 'breachback.access_token'

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_KEY, token)
    } else {
      window.localStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export class ApiRequestError extends Error {
  status: number
  code: string
  details: ApiErrorDetail[]

  constructor(status: number, code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function describeApiError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.details.length > 0) {
      const detailText = error.details.map((d) => `${d.field}: ${d.message}`).join('; ')
      return `${error.message} (${detailText})`
    }
    return error.message
  }
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected request error'
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  formData?: FormData
  skipAuth?: boolean
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, formData, skipAuth = false } = options
  const headers = new Headers()

  if (!skipAuth) {
    const token = getStoredToken()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
  }

  let requestBody: BodyInit | undefined
  if (formData) {
    requestBody = formData
  } else if (body !== undefined) {
    headers.set('Content-Type', 'application/json')
    requestBody = JSON.stringify(body)
  }

  const url = `${env.apiBaseUrl}${path}`
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers,
      body: requestBody,
    })
  } catch {
    throw new ApiRequestError(
      0,
      'network_error',
      'Unable to reach the BreachBack API server. Verify the backend is running.',
    )
  }

  const text = await response.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
  }

  if (!response.ok) {
    const errPayload = parsed as Partial<ApiErrorPayload> | null
    const code = errPayload?.error?.code ?? `http_${response.status}`
    const message = errPayload?.error?.message ?? (response.statusText || 'Request failed')
    const details = errPayload?.error?.details ?? []

    if (response.status === 401 && !skipAuth && unauthorizedHandler) {
      unauthorizedHandler()
    }
    throw new ApiRequestError(response.status, code, message, details)
  }

  return parsed as T
}
