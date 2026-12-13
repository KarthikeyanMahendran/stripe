import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { AlertCircle, BellRing, CreditCard, FileCheck2, Info, LayoutGrid, LogOut, ShieldCheck } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'

const PORTAL_NAV = [
  { to: '/portal', label: 'Status', icon: LayoutGrid, end: true },
  { to: '/portal/alerts', label: 'Alerts', icon: BellRing, end: false },
  { to: '/portal/incidents', label: 'Incidents', icon: AlertCircle, end: false },
  { to: '/portal/credits', label: 'Credits', icon: FileCheck2, end: false },
  { to: '/portal/invoices', label: 'Invoices', icon: CreditCard, end: false },
]

export function CustomerLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="bg-indigo-950 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/5 text-gold-300 ring-1 ring-gold-400/40">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <p className="text-base font-bold tracking-tight">BreachBack</p>
              <p className="text-xs text-indigo-200">Your service, your credits, in the open</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-indigo-200 sm:inline">{user?.email}</span>
            <button type="button" onClick={() => { logout(); navigate('/login', { replace: true }) }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/10">
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6" aria-label="Portal navigation">
          {PORTAL_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) =>
                `inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                  isActive ? 'border-gold-400 text-white' : 'border-transparent text-indigo-200 hover:text-white'
                }`}>
              <Icon className="h-3.5 w-3.5" /> {label}
            </NavLink>
          ))}
        </nav>
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6">
        <div className="flex items-start gap-2.5 rounded-xl border border-gold-200 bg-gold-50 px-4 py-2.5 text-xs text-gold-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Credits are applied to your Stripe invoices, not paid as cash. Amounts <em>under review</em> are estimates
            until your provider approves them.
          </p>
        </div>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  )
}
