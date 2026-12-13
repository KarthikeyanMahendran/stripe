import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Modal } from './Modal'

interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'primary' | 'danger'
  showNote?: boolean
  noteRequired?: boolean
  noteLabel?: string
  notePlaceholder?: string
  busy?: boolean
  onClose: () => void
  onConfirm: (note: string) => void | Promise<void>
}

function ConfirmDialogBody({
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  showNote = false,
  noteRequired = false,
  noteLabel = 'Reason / Audit Note',
  notePlaceholder = 'Add context for the audit log...',
  busy = false,
  onClose,
  onConfirm,
}: Omit<ConfirmDialogProps, 'open'>) {
  const [note, setNote] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (showNote && noteRequired && !note.trim()) {
      setValidationError('A reason is required for this action.')
      return
    }
    setValidationError(null)
    await onConfirm(note.trim())
  }

  return (
    <Modal open title={title} onClose={onClose} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-3">
          {variant === 'danger' ? (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600">
              <AlertTriangle className="h-4 w-4" />
            </div>
          ) : null}
          <p className="text-sm text-slate-600">{description}</p>
        </div>

        {showNote ? (
          <div>
            <label className="block text-xs font-medium text-slate-700">
              {noteLabel} {noteRequired ? <span className="text-rose-600">*</span> : '(optional)'}
            </label>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={notePlaceholder}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
            {validationError ? (
              <p className="mt-1 text-xs font-medium text-rose-600">{validationError}</p>
            ) : null}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`rounded-lg px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50 ${
              variant === 'danger'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  if (!props.open) return null
  const { open: _open, ...rest } = props
  return <ConfirmDialogBody {...rest} />
}
