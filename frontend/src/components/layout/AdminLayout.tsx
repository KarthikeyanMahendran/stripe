import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertOctagon,
  BellRing,
  Bell,
  CheckCheck,
  CreditCard,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  Server,
  Settings,
  ShieldCheck,
  Wallet,
  Workflow,
  X,
} from 'lucide-react'
import { api } from '../../api/endpoints'
import type { NotificationOut } from '../../api/types'
import { useAuth } from '../../contexts/AuthContext'
import { formatDateTime } from '../../utils/format'

const SECTIONS = [
  {
    label: 'Monitor',
    items: [
      { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/admin/services', label: 'Services & Probes', icon: Server },
      { to: '/admin/incidents', label: 'Incidents', icon: AlertOctagon },
    ],
  },
  {
    label: 'SLA & Billing',
    items: [
      { to: '/admin/contracts', label: 'Contracts & SLA', icon: FileText },
      { to: '/admin/credits', label: 'Credits & Ledger', icon: Activity },
      { to: '/admin/billing', label: 'Billing & Stripe', icon: CreditCard },
      { to: '/admin/payments', label: 'Payments', icon: Wallet },
    ],
  },
  {
    label: 'Client Trust',
    items: [
      { to: '/admin/backtest', label: 'Backtest', icon: FlaskConical },
      { to: '/admin/alerts', label: 'Client Alerts', icon: BellRing },
      { to: '/admin/settings', label: 'Settings', icon: Settings },
    ],
  },
  {
    label: 'Marketplace',
    items: [
      { to: '/admin/policies', label: 'Policies', icon: Scale },
      { to: '/admin/adjustments', label: 'Events & Adjustments', icon: Workflow },
    ],
  },
  {
    label: 'Governance',
    items: [{ to: '/admin/audit', label: 'Audit Log', icon: History }],
  },
]

function Brand({ compact }: { compact: boolean }) {
  return (
    <div className={`flex min-h-14 items-center gap-2.5 border-b border-slate-200 ${compact ? 'justify-center' : 'px-5'}`}>
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-900 text-gold-300 ring-1 ring-gold-400/40">
        <ShieldCheck className="h-4 w-4" />
      </div>
      {compact ? null : (
        <div className="overflow-hidden">
          <p className="text-[17px] font-extrabold leading-tight tracking-tight text-slate-950">BreachBack</p>
          <p className="truncate text-xs text-slate-500">Provider Console</p>
        </div>
      )}
    </div>
  )
}

function Nav({ compact, onNavigate }: { compact: boolean; onNavigate?: () => void }) {
  return (
    <nav className="flex-1 overflow-y-auto py-3" aria-label="Provider navigation">
      {SECTIONS.map((section) => (
        <div key={section.label} className="mb-1">
          {compact ? (
            <div className="mx-4 my-2 h-px bg-slate-100" />
          ) : (
            <p className="px-5 pt-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
              {section.label}
            </p>
          )}
          {section.items.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onNavigate}
              title={compact ? label : undefined}
              className={({ isActive }) =>
                `relative mx-2.5 flex items-center gap-3 rounded-md px-2.5 py-2 text-[13px] font-medium transition ${
                  compact ? 'justify-center' : ''
                } ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-900 before:absolute before:top-1.5 before:bottom-1.5 before:-left-2.5 before:w-[3px] before:rounded-r before:bg-gold-400'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`
              }
            >
              <Icon className="h-[17px] w-[17px] shrink-0" />
              {compact ? null : <span>{label}</span>}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  )
}

export function AdminLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState<NotificationOut[]>([])
  const [shadowMode, setShadowMode] = useState(false)

  const loadHeader = useCallback(async () => {
    try {
      const [list, settings] = await Promise.all([api.listNotifications(false), api.getSettings()])
      setNotifications(list)
      setShadowMode(settings.shadow_mode)
    } catch {
      // the pages surface errors; the header stays quiet
    }
  }, [])

  useEffect(() => {
    const first = window.setTimeout(() => void loadHeader(), 0)
    const timer = window.setInterval(() => void loadHeader(), 20000)
    window.addEventListener('breachback:settings', loadHeader)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
      window.removeEventListener('breachback:settings', loadHeader)
    }
  }, [loadHeader])

  const unread = notifications.filter((n) => !n.read_at).length

  const markRead = async (id: string) => {
    try {
      const updated = await api.markNotificationRead(id)
      setNotifications((prev) => prev.map((n) => (n.id === id ? updated : n)))
    } catch {
      // ignore
    }
  }

  const signOut = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const initial = (user?.email ?? '?').charAt(0).toUpperCase()

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900">
      <aside
        className={`hidden shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-300 lg:flex ${
          collapsed ? 'w-16' : 'w-[260px]'
        }`}
      >
        <Brand compact={collapsed} />
        <Nav compact={collapsed} />
        <div className={`border-t border-slate-200 p-3 ${collapsed ? 'flex justify-center' : ''}`}>
          <button type="button" onClick={signOut} title="Sign out"
            className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-[13px] font-medium text-slate-600 transition hover:bg-rose-50 hover:text-rose-600 ${collapsed ? '' : 'w-full'}`}>
            <LogOut className="h-4 w-4" />
            {collapsed ? null : 'Sign out'}
          </button>
        </div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-indigo-950/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-[260px] flex-col bg-white shadow-xl">
            <Brand compact={false} />
            <Nav compact={false} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button type="button" aria-label="Toggle navigation"
              onClick={() => (window.innerWidth >= 1024 ? setCollapsed((c) => !c) : setMobileOpen(true))}
              className="rounded-md p-2 text-slate-600 transition hover:bg-slate-100">
              <Menu className="h-[18px] w-[18px]" />
            </button>
            <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Stripe sandbox
            </span>
            {shadowMode ? (
              <NavLink to="/admin/settings"
                className="inline-flex items-center gap-1.5 rounded-full border border-gold-300 bg-gold-50 px-2.5 py-1 text-[11px] font-semibold text-gold-700">
                Shadow mode: no money moves
              </NavLink>
            ) : null}
          </div>

          <div className="relative flex items-center gap-2">
            <button type="button" aria-label="Notifications" onClick={() => setNotifOpen((o) => !o)}
              className="relative rounded-md p-2 text-slate-600 transition hover:bg-slate-100">
              <Bell className="h-[18px] w-[18px]" />
              {unread > 0 ? (
                <span className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold-500 px-1 text-[10px] font-bold text-white">
                  {unread}
                </span>
              ) : null}
            </button>
            {notifOpen ? (
              <div className="card absolute top-11 right-0 z-40 w-80 overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <span className="text-xs font-semibold text-slate-900">Notifications ({unread} unread)</span>
                  <button type="button" onClick={() => setNotifOpen(false)} className="text-slate-400 hover:text-slate-700">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-slate-500">Nothing yet.</p>
                  ) : (
                    notifications.slice(0, 15).map((n) => (
                      <div key={n.id} className={`px-4 py-3 text-xs ${n.read_at ? '' : 'bg-gold-50/50'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold capitalize text-slate-800">{n.kind.replace(/_/g, ' ')}</span>
                          {!n.read_at ? (
                            <button type="button" onClick={() => void markRead(n.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-800">
                              <CheckCheck className="h-3 w-3" /> Read
                            </button>
                          ) : null}
                        </div>
                        <p className="mt-1 text-slate-600">{n.message}</p>
                        <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(n.created_at)}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}
            <div className="ml-1 hidden items-center gap-2.5 border-l border-slate-200 pl-3 sm:flex">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-900 text-xs font-semibold text-gold-200">
                {initial}
              </div>
              <div className="leading-tight">
                <p className="text-xs font-medium text-slate-800">{user?.email}</p>
                <p className="text-[11px] capitalize text-slate-500">{user?.role}</p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-7">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
