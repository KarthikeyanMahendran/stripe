import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowRight, Lock, Mail, ShieldCheck } from 'lucide-react'
import { api } from '../api/endpoints'
import { describeApiError } from '../api/client'
import { useAuth } from '../contexts/AuthContext'

const SEEDED_EMAILS = [
  { role: 'Provider Admin', email: 'admin@demo.example.com' },
  { role: 'Finance Reviewer', email: 'finance@demo.example.com' },
  { role: 'Read-only Viewer', email: 'viewer@demo.example.com' },
  { role: 'Customer Portal', email: 'customer@demo.example.com' },
]

export function LoginPage() {
  const { user, isAuthenticated, login } = useAuth()
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)

  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(user.role === 'customer' ? '/portal' : '/admin', { replace: true })
    }
  }, [isAuthenticated, user, navigate])

  useEffect(() => {
    let active = true
    api
      .health()
      .then(() => {
        if (active) setApiOnline(true)
      })
      .catch(() => {
        if (active) setApiOnline(false)
      })
    return () => {
      active = false
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const me = await login(email, password)
      navigate(me.role === 'customer' ? '/portal' : '/admin', { replace: true })
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">Sign in to BreachBack</h1>
          <p className="mt-1 text-sm text-slate-600">
            SLA verification, credit ledger, and Stripe invoice settlement
          </p>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          <div className="mb-5 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="font-medium text-slate-600">Backend API status</span>
            {apiOnline === null ? (
              <span className="text-slate-500">Checking /health...</span>
            ) : apiOnline ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Connected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                <span className="h-2 w-2 rounded-full bg-rose-500" /> Unreachable (start uvicorn on :8000)
              </span>
            )}
          </div>

          {error ? (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-semibold text-slate-700">
                Work Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@demo.example.com"
                  className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold text-slate-700">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 border-t border-slate-100 pt-5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Seeded account emails (use SEED_PASSWORD from .env)
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {SEEDED_EMAILS.map((item) => (
                <button
                  key={item.email}
                  type="button"
                  onClick={() => setEmail(item.email)}
                  className="flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50"
                >
                  <span className="text-[11px] font-semibold text-slate-800">{item.role}</span>
                  <span className="truncate text-[11px] text-slate-500">{item.email}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
