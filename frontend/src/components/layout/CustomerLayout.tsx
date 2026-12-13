import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { AlertCircle, CreditCard, FileCheck2, Info, LayoutGrid, LogOut, ShieldCheck } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'

const PORTAL_NAV = [
  { to: '/portal', label: 'Service Status & SLA', icon: LayoutGrid, end: true },
  { to: '/portal/incidents', label: 'Incident History', icon: AlertCircle, end: false },
  { to: '/portal/credits', label: 'Credit Ledger', icon: FileCheck2, end: false },
  { to: '/portal/invoices', label: 'Invoices & Applied Credits', icon: CreditCard, end: false },
]

export function CustomerLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900">BreachBack</span>
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                  Customer Portal (Read-Only)
                </span>
              </div>
              <p className="text-xs text-slate-500">Transparent SLA verification & invoice credit ledger</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-slate-600">{user?.email}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>

        <nav
          className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6"
          aria-label="Customer Portal Navigation"
        >
          {PORTAL_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                  isActive
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`
              }
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </NavLink>
          ))}
        </nav>
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6">
        <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <p>
            <strong>Billing transparency notice:</strong> SLA credits are applied as adjustments to eligible Stripe invoices and are{' '}
            <strong>not cash refunds</strong>. Credits marked <em>under review</em> are pending provider approval and are not yet applied balances.
          </p>
        </div>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  )
}
