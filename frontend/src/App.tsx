import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AdminLayout } from './components/layout/AdminLayout'
import { CustomerLayout } from './components/layout/CustomerLayout'
import { LoadingState } from './components/ui/StatePanel'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { ToastProvider } from './contexts/ToastContext'
import { AuditLogPage } from './pages/admin/AuditLogPage'
import { BillingPage } from './pages/admin/BillingPage'
import { ContractsPage } from './pages/admin/ContractsPage'
import { CreditsPage } from './pages/admin/CreditsPage'
import { IncidentDetailPage } from './pages/admin/IncidentDetailPage'
import { IncidentsPage } from './pages/admin/IncidentsPage'
import { OverviewPage } from './pages/admin/OverviewPage'
import { ServiceDetailPage } from './pages/admin/ServiceDetailPage'
import { ServicesPage } from './pages/admin/ServicesPage'
import { LoginPage } from './pages/LoginPage'
import { PortalCreditsPage } from './pages/portal/PortalCreditsPage'
import { PortalIncidentsPage } from './pages/portal/PortalIncidentsPage'
import { PortalInvoicesPage } from './pages/portal/PortalInvoicesPage'
import { PortalOverviewPage } from './pages/portal/PortalOverviewPage'

function RootRedirect() {
  const { loading, isAuthenticated, isCustomer } = useAuth()
  if (loading) return <LoadingState label="Restoring session..." />
  if (!isAuthenticated) return <Navigate to="/login" replace />
  return <Navigate to={isCustomer ? '/portal' : '/admin'} replace />
}

function RequireStaff({ children }: { children: ReactNode }) {
  const { loading, isAuthenticated, isStaff } = useAuth()
  if (loading) return <LoadingState label="Verifying credentials..." />
  if (!isAuthenticated) return <Navigate to="/login" replace />
  if (!isStaff) return <Navigate to="/portal" replace />
  return <>{children}</>
}

function RequireCustomer({ children }: { children: ReactNode }) {
  const { loading, isAuthenticated, isCustomer } = useAuth()
  if (loading) return <LoadingState label="Verifying portal access..." />
  if (!isAuthenticated) return <Navigate to="/login" replace />
  if (!isCustomer) return <Navigate to="/admin" replace />
  return <>{children}</>
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/login" element={<LoginPage />} />

            <Route
              path="/admin"
              element={
                <RequireStaff>
                  <AdminLayout />
                </RequireStaff>
              }
            >
              <Route index element={<OverviewPage />} />
              <Route path="services" element={<ServicesPage />} />
              <Route path="services/:id" element={<ServiceDetailPage />} />
              <Route path="contracts" element={<ContractsPage />} />
              <Route path="incidents" element={<IncidentsPage />} />
              <Route path="incidents/:id" element={<IncidentDetailPage />} />
              <Route path="credits" element={<CreditsPage />} />
              <Route path="billing" element={<BillingPage />} />
              <Route path="audit" element={<AuditLogPage />} />
            </Route>

            <Route
              path="/portal"
              element={
                <RequireCustomer>
                  <CustomerLayout />
                </RequireCustomer>
              }
            >
              <Route index element={<PortalOverviewPage />} />
              <Route path="incidents" element={<PortalIncidentsPage />} />
              <Route path="credits" element={<PortalCreditsPage />} />
              <Route path="invoices" element={<PortalInvoicesPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
