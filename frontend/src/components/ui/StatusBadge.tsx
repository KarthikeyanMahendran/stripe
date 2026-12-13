import { humanizeSnake } from '../../utils/format'

type Tone = 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate' | 'sky'

const TONE_CLASSES: Record<Tone, string> = {
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  rose: 'border-rose-200 bg-rose-50 text-rose-800',
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  sky: 'border-sky-200 bg-sky-50 text-sky-800',
  slate: 'border-slate-200 bg-slate-100 text-slate-700',
}

const DOT_CLASSES: Record<Tone, string> = {
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  indigo: 'bg-indigo-500',
  sky: 'bg-sky-500',
  slate: 'bg-slate-400',
}

function toneForStatus(status: string): Tone {
  switch (status) {
    case 'healthy':
    case 'operational':
    case 'success':
    case 'approved':
    case 'applied':
    case 'evaluated':
    case 'completed':
      return 'emerald'
    case 'unhealthy':
    case 'disrupted':
    case 'failure':
    case 'confirmed':
    case 'rejected':
    case 'failed':
    case 'settlement_failed':
    case 'voided':
      return 'rose'
    case 'verifying':
    case 'pending_approval':
    case 'under review':
    case 'under_review':
    case 'processing':
    case 'monitor_error':
    case 'draft':
      return 'amber'
    case 'detected':
    case 'resolved':
      return 'sky'
    case 'created':
    case 'credit':
      return 'indigo'
    default:
      return 'slate'
  }
}

export function StatusBadge({
  status,
  label,
  tone,
}: {
  status: string
  label?: string
  tone?: Tone
}) {
  const resolvedTone = tone ?? toneForStatus(status)
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${TONE_CLASSES[resolvedTone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[resolvedTone]}`} aria-hidden="true" />
      {label ?? humanizeSnake(status)}
    </span>
  )
}
