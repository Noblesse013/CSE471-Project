import { useEffect, useRef } from 'react'

// An "Are you sure?" pop-up. Uses the browser's <dialog>, which keeps keyboard focus inside it
// and closes on Escape (unless busy).
export default function ConfirmDialog({ open, title, children, confirmLabel, cancelLabel = 'Keep it', danger = false, busy = false, onConfirm, onCancel }) {
  const ref = useRef(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onCancel()
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-[18px] border-2 border-ink bg-paper p-0 text-ink shadow-raised backdrop:bg-ink/55 backdrop:backdrop-blur-sm"
    >
      <div className="p-6 sm:p-7">
        <h2 id="confirm-dialog-title" className="section-title">{title}</h2>
        <div className="mt-3 space-y-3 text-sm text-gray-700">{children}</div>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="btn btn-secondary"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`btn ${danger ? 'bg-red-700 text-white hover:bg-red-800' : 'btn-primary'}`}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  )
}
