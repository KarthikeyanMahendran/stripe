import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { History, RefreshCw, Search } from 'lucide-react'
import { api } from '../../api/endpoints'
import { describeApiError } from '../../api/client'
import type { AuditOut } from '../../api/types'
import { EmptyState, ErrorBanner, LoadingState } from '../../components/ui/StatePanel'
import { formatDateTime, shortId } from '../../utils/format'

function entityLink(entityType: string, entityId: string): string | null {
  if (entityType === 'incidents') return `/admin/incidents/${entityId}`
  if (entityType === 'services') return `/admin/services/${entityId}`
  if (entityType === 'credit_entries') return '/admin/credits'
  if (entityType === 'sla_rule_versions' || entityType === 'sla_rules') return '/admin/contracts'
  if (entityType === 'settlement_batches') return '/admin/billing'
  return null
}

export function AuditLogPage() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [logs, setLogs] = useState<AuditOut[]>([])
  const [search, setSearch] = useState('')

  const loadData = useCallback(async () => {
    setError(null)
    try {
      const list = await api.listAuditLogs({ limit: 200 })
      setLogs(list)
    } catch (err) {
      setError(describeApiError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const filtered = logs.filter((item) => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      item.action.toLowerCase().includes(q) ||
      item.entity_type.toLowerCase().includes(q) ||
      item.entity_id.toLowerCase().includes(q) ||
      (item.actor_user_id ?? '').toLowerCase().includes(q)
    )
  })

  if (loading) return <LoadingState label="Loading immutable audit log..." />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Audit Log</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Immutable PostgreSQL trigger-protected trail of rule approvals, incident reviews, credit decisions, and settlements
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData()} /> : null}

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by action, entity type, entity ID, or actor..."
          className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No audit records found"
          description="Actions taken across services, rules, incidents, credits, and Stripe settlements are logged here automatically."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((entry, idx) => {
                  const href = entityLink(entry.entity_type, entry.entity_id)
                  return (
                    <tr key={`${entry.created_at}-${idx}`} className="hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                        {formatDateTime(entry.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                          <History className="h-3 w-3 text-indigo-600" />
                          {entry.action}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                        {entry.entity_type}:{' '}
                        {href ? (
                          <Link to={href} className="font-semibold text-indigo-600 hover:underline">
                            {shortId(entry.entity_id)}
                          </Link>
                        ) : (
                          shortId(entry.entity_id)
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                        {entry.actor_user_id ? shortId(entry.actor_user_id) : 'system / worker'}
                      </td>
                      <td className="max-w-md truncate px-4 py-3 font-mono text-[11px] text-slate-500">
                        {Object.keys(entry.detail).length > 0 ? JSON.stringify(entry.detail) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
