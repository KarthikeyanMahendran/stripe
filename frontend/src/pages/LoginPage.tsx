import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  FlaskConical,
  Lock,
  Mail,
  ReceiptText,
  Scale,
  ShieldCheck,
} from 'lucide-react'
import { api } from '../api/endpoints'
import { describeApiError } from '../api/client'
import { useAuth } from '../contexts/AuthContext'

// Sandbox demo accounts, shown on purpose for the hackathon. They hold no real money.
const DEMO_PASSWORD = 'BreachBack@2026'
const DEMO_GROUPS = [
  { name: 'Live demo · Acme', note: 'Run an outage end to end', accounts: [
    { role: 'Admin', email: 'admin@demo.example.com' },
    { role: 'Finance', email: 'finance@demo.example.com' },
    { role: 'Customer', email: 'customer@demo.example.com' },
  ] },
  { name: 'Northwind Cloud', note: '6 months of history', accounts: [
    { role: 'Admin', email: 'admin@northwind.example.com' },
    { role: 'Finance', email: 'finance@northwind.example.com' },
    { role: 'Customer', email: 'customer@northwind.example.com' },
  ] },
]

const SLIDES = [
  { title: 'See what you owe before you connect anything', sub: 'Backtest your SLA on past outages. No account, nothing stored.', Icon: FlaskConical },
  { title: 'Clients hear from you first', sub: 'Signed alerts the moment an outage is confirmed, and again when it is fixed.', Icon: BellRing },
  { title: 'Credits land on the invoice', sub: 'Approved credits and goodwill settle on Stripe as clear, labelled lines.', Icon: ReceiptText },
  { title: 'Who bears the cost, decided fairly', sub: 'Marketplace policies that balance rider, driver and platform, with every reason shown.', Icon: Scale },
]

export function LoginPage() {
  const { user, isAuthenticated, login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)
  const [slide, setSlide] = useState(0)

  useEffect(() => {
    if (isAuthenticated && user) navigate(user.role === 'customer' ? '/portal' : '/admin', { replace: true })
  }, [isAuthenticated, user, navigate])

  useEffect(() => {
    let active = true
    api.health().then(() => active && setApiOnline(true)).catch(() => active && setApiOnline(false))
    const timer = window.setInterval(() => setSlide((s) => (s + 1) % SLIDES.length), 4500)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  const submit = async (e: React.FormEvent) => {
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

  const quickLogin = async (address: string) => {
    setEmail(address)
    setPassword(DEMO_PASSWORD)
    setError(null)
    setSubmitting(true)
    try {
      const me = await login(address, DEMO_PASSWORD)
      navigate(me.role === 'customer' ? '/portal' : '/admin', { replace: true })
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setSubmitting(false)
    }
  }

  const current = SLIDES[slide]

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[minmax(420px,1fr)_1.15fr]">
      <div className="flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-sm">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-900 text-gold-300 ring-1 ring-gold-400/40">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-slate-950">BreachBack</span>
          </div>

          <h1 className="mt-10 text-2xl font-semibold tracking-tight text-slate-950">Sign in</h1>
          <p className="mt-1 text-sm text-slate-500">to the provider console or your customer portal</p>

          {apiOnline === false ? (
            <div className="mt-5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> The API is not reachable right now. It may be waking up: try again in a minute.
            </div>
          ) : null}
          {error ? (
            <div role="alert" className="mt-5 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
            </div>
          ) : null}

          <form onSubmit={(e) => void submit(e)} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="field-label">Email</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input id="email" type="email" required autoComplete="username" value={email}
                  onChange={(e) => setEmail(e.target.value)} className="field pl-9" placeholder="you@company.com" />
              </div>
            </div>
            <div>
              <label htmlFor="password" className="field-label">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input id="password" type="password" required autoComplete="current-password" value={password}
                  onChange={(e) => setPassword(e.target.value)} className="field pl-9" />
              </div>
            </div>
            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5 text-sm">
              {submitting ? 'Signing in…' : 'Sign in'} <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-7 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              One-click demo sign-in · password <span className="font-mono normal-case text-slate-800">{DEMO_PASSWORD}</span>
            </p>
            {DEMO_GROUPS.map((g) => (
              <div key={g.name} className="mt-3">
                <p className="text-xs font-semibold text-slate-800">{g.name} <span className="font-normal text-slate-500">· {g.note}</span></p>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {g.accounts.map((a) => (
                    <button key={a.email} type="button" disabled={submitting} title={a.email}
                      onClick={() => void quickLogin(a.email)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 transition hover:border-gold-300 hover:bg-gold-50 disabled:opacity-50">
                      {a.role}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <Link to="/try" className="mt-6 inline-flex items-center gap-1.5 text-xs font-semibold text-gold-600 hover:text-gold-700">
            <FlaskConical className="h-3.5 w-3.5" /> No account? Backtest your SLA first
          </Link>
        </div>
      </div>

      <div className="relative hidden overflow-hidden bg-indigo-950 lg:flex lg:items-center lg:justify-center">
        <div className="absolute -top-32 -right-32 h-96 w-96 rounded-full bg-gold-400/10 blur-3xl" />
        <div className="absolute -bottom-40 -left-20 h-[28rem] w-[28rem] rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="relative max-w-md px-10">
          <div key={slide} className="animate-[fadein_600ms_ease]">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/5 text-gold-300 ring-1 ring-gold-400/30">
              <current.Icon className="h-7 w-7" />
            </div>
            <h2 className="mt-8 text-3xl font-semibold leading-tight tracking-tight text-white">{current.title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-indigo-200">{current.sub}</p>
          </div>
          <div className="mt-10 flex gap-2">
            {SLIDES.map((s, i) => (
              <button key={s.title} type="button" aria-label={`Show slide ${i + 1}`} onClick={() => setSlide(i)}
                className={`h-1.5 rounded-full transition-all ${i === slide ? 'w-8 bg-gold-400' : 'w-3 bg-white/20'}`} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
