import { PRIMARY_BUTTON, SECONDARY_BUTTON } from './Dashboard.jsx'

// The look of an action form: Update progress, Report delay, Cancel pickup and Assign collector on
// the pickup page (#83-#85), and Confirm what arrived on a delivered pickup's food outcome.
export const INPUT = 'input mt-1.5'

// The shared frame of an action panel: title, body, and Save / Cancel buttons along the bottom.
export function ActionPanel({ title, children, error, saveLabel, saveClass = PRIMARY_BUTTON, busy, onSave, onClose }) {
  return (
    <form
      onSubmit={(event) => { event.preventDefault(); onSave() }}
      className="card-muted mt-6 p-5 sm:p-6"
    >
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      <div className="mt-4 space-y-4">{children}</div>
      {error && <p role="alert" className="alert alert-error mt-4">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={`${saveClass} disabled:opacity-60`}>{busy ? 'Saving…' : saveLabel}</button>
        <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>Cancel</button>
      </div>
    </form>
  )
}
