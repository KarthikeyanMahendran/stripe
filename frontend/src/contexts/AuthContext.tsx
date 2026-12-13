import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../api/endpoints'
import { getStoredToken, setStoredToken, setUnauthorizedHandler } from '../api/client'
import type { Role, UserOut } from '../api/types'

interface AuthContextValue {
  user: UserOut | null
  loading: boolean
  isAuthenticated: boolean
  role: Role | null
  isStaff: boolean
  isAdmin: boolean
  isFinance: boolean
  isCustomer: boolean
  login: (email: string, password: string) => Promise<UserOut>
  logout: () => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserOut | null>(null)
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()))

  const logout = useCallback(() => {
    setStoredToken(null)
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    const token = getStoredToken()
    if (!token) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const me = await api.me()
      setUser(me)
    } catch {
      setStoredToken(null)
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(logout)
    return () => setUnauthorizedHandler(null)
  }, [logout])

  useEffect(() => {
    void refreshUser()
  }, [refreshUser])

  const login = useCallback(async (email: string, password: string) => {
    const tokenRes = await api.login(email.trim(), password)
    setStoredToken(tokenRes.access_token)
    const me = await api.me()
    setUser(me)
    return me
  }, [])

  const role = user?.role ?? null
  const isStaff = role === 'admin' || role === 'finance' || role === 'viewer'
  const isAdmin = role === 'admin'
  const isFinance = role === 'admin' || role === 'finance'
  const isCustomer = role === 'customer'

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: Boolean(user),
        role,
        isStaff,
        isAdmin,
        isFinance,
        isCustomer,
        login,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider')
  }
  return ctx
}
