import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertOctagon,
  Bell,
  CheckCheck,
  CreditCard,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react'
import { api } from '../../api/endpoints'
import type { NotificationOut } from '../../api/types'
import { useAuth } from '../../contexts/AuthContext'
import { formatDateTime } from '../../utils/format'

const NAV_ITEMS = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/services', label: 'Services & Probes', icon: Server, end: false },
  { to: '/admin/contracts', label: 'Contracts & SLA', icon: FileText, end: false },
  { to: '/admin/incidents', label: 'Incidents', icon: AlertOctagon, end: false },
  { to: '/admin/credits', label: 'Credits & Ledger', icon: Activity, end: false },
  { to: '/admin/billing', label: 'Billing & Stripe', icon: CreditCard, end: false },
  { to: '/admin/audit', label: 'Audit Log', icon: History, end: false },
]

export function AdminLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState<NotificationOut[]>([])

  const loadNotifications = useCallback(async () => {
    try {
      const list = await api.listNotifications(false)
      setNotifications(list)
    } catch {
      // Ignore notification background fetch error; main views surface errors cleanly
    }
  }, [])

  useEffect(() => {
    void loadNotifications()
    const timer = window.setInterval(() => {
      void loadNotifications()
    }, 30000)
    return () => window.clearInterval(timer)
  }, [loadNotifications])

  const unreadCount = notifications.filter((n) => !n.read_at).length

  const handleMarkRead = async (id: string) => {
    try {
      const updated = await api.markNotificationRead(id)
      setNotifications((prev) => prev.map((n) => (n.id === id ? updated : n)))
    } catch {
      // ignore
    }
  }

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  const renderNavLinks = (onClick?: () => void) => (
    <nav className="space-y-1 px-3 py-4" aria-label="Provider Admin Navigation">
      {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onClick}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
              isActive
                ? 'bg-indigo-50 text-indigo-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-slate-900">BreachBack</p>
            <p className="text-[11px] font-medium text-slate-500">Provider Console</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">{renderNavLinks()}</div>

        <div className="border-t border-slate-200 p-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-xs font-semibold text-slate-800 truncate">{user?.email}</p>
            <p className="mt-0.5 text-[11px] uppercase tracking-wider text-indigo-600 font-semibold">
              Role: {user?.role}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-indigo-600" />
                <span className="text-sm font-bold text-slate-900">BreachBack</span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {renderNavLinks(() => setSidebarOpen(false))}
            </div>
            <div className="border-t border-slate-200 p-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
              Stripe Sandbox Enforced
            </span>
          </div>

          <div className="relative flex items-center gap-3">
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-100"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white">
                  {unreadCount}
                </span>
              ) : null}
            </button>

            {notifOpen ? (
              <div className="absolute top-12 right-0 z-40 w-80 rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <span className="text-xs font-semibold text-slate-900">
                    Activity Notifications ({unreadCount} unread)
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-slate-500">
                      No notifications recorded.
                    </p>
                  ) : (
                    notifications.slice(0, 15).map((n) => (
                      <div
                        key={n.id}
                        className={`px-4 py-3 text-xs ${n.read_at ? 'bg-white' : 'bg-indigo-50/40'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-slate-800">{n.kind}</span>
                          {!n.read_at ? (
                            <button
                              type="button"
                              onClick={() => void handleMarkRead(n.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-800"
                            >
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

            <div className="hidden items-center gap-2 text-xs text-slate-600 sm:flex">
              <span className="font-medium text-slate-800">{user?.email}</span>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold uppercase text-slate-700">
                {user?.role}
              </span>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
