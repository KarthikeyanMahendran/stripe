import { ArrowRight } from 'lucide-react'
import { formatMinorCurrency } from '../../utils/format'

const PARTY_STYLE: Record<string, string> = {
  rider: 'bg-sky-50 text-sky-800 border-sky-200',
  driver: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  merchant: 'bg-violet-50 text-violet-800 border-violet-200',
  platform: 'bg-indigo-950 text-gold-200 border-indigo-900',
}

export function PartyChip({ role, refId }: { role: string; refId?: string | null }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${PARTY_STYLE[role] ?? 'bg-slate-100 text-slate-700 border-slate-200'}`}>
      {role}{refId ? <span className="font-mono font-normal opacity-70">{refId}</span> : null}
    </span>
  )
}

export function LegRow({ payer, payee, amount, currency, label, payerRef, payeeRef }: {
  payer: string; payee: string; amount: number; currency: string; label: string; payerRef?: string | null; payeeRef?: string | null
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
      <PartyChip role={payer} refId={payerRef} />
      <ArrowRight className="h-3.5 w-3.5 text-gold-500" />
      <PartyChip role={payee} refId={payeeRef} />
      <span className="text-xs text-slate-500">{label}</span>
      <span className="ml-auto text-sm font-semibold tabular-nums text-slate-900">{formatMinorCurrency(amount, currency)}</span>
    </div>
  )
}

export function NetSummary({ net, currency }: { net: Record<string, number>; currency: string }) {
  const parties = ['rider', 'driver', 'merchant', 'platform'].filter((p) => p in net)
  if (!parties.length) return <p className="text-xs text-slate-500">No one pays anything.</p>
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {parties.map((p) => (
        <div key={p} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{p}</p>
          <p className={`mt-0.5 text-sm font-semibold tabular-nums ${net[p] > 0 ? 'text-emerald-700' : net[p] < 0 ? 'text-rose-700' : 'text-slate-700'}`}>
            {net[p] > 0 ? '+' : ''}{formatMinorCurrency(net[p], currency)}
          </p>
        </div>
      ))}
    </div>
  )
}
