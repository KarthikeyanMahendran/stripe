import { Check } from 'lucide-react'

export function ProgressPipeline({
  stages,
  current,
  terminalNegative,
}: {
  stages: string[]
  current: string
  terminalNegative?: string
}) {
  if (terminalNegative && current === terminalNegative) {
    return (
      <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
        <span className="h-2 w-2 rounded-full bg-slate-400" />
        Closed as <span className="font-semibold capitalize text-slate-800">{terminalNegative}</span>
      </div>
    )
  }

  const activeIndex = stages.indexOf(current)

  return (
    <ol className="flex flex-wrap items-center gap-1.5">
      {stages.map((stage, idx) => {
        const done = activeIndex > idx || (activeIndex === stages.length - 1 && idx === stages.length - 1)
        const isCurrent = activeIndex === idx
        return (
          <li key={stage} className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium capitalize ${
                isCurrent
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-800 ring-2 ring-indigo-100'
                  : done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-400'
              }`}
            >
              {done && !isCurrent ? (
                <Check className="h-3 w-3 text-emerald-600" />
              ) : (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isCurrent ? 'bg-indigo-600' : done ? 'bg-emerald-500' : 'bg-slate-300'
                  }`}
                />
              )}
              {stage}
            </span>
            {idx < stages.length - 1 ? (
              <span className="text-xs text-slate-300" aria-hidden="true">
                →
              </span>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}
