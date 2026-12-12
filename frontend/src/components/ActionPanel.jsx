import { PRIMARY_BUTTON, SECONDARY_BUTTON } from './Dashboard.jsx'

// The look of an action form: Update progress, Report delay, Cancel pickup and Assign collector on
// the pickup page (#83-#85), and Confirm what arrived on a delivered pickup's food outcome (#99).
export const INPUT = 'mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700'

// The shared frame of an action panel: title, body, and Save / Cancel buttons along the bottom.
export function ActionPanel({ title, children, error, saveLabel, saveClass = PRIMARY_BUTTON, busy, onSave, onClose }) {
  return (
    <form
      onSubmit={(event) => { event.preventDefault(); onSave() }}
      className="mt-6 rounded-xl border border-gray-200 bg-gray-50 p-5"
    >
      <h3 className="text-base font-semibold text-gray-900">{title}</h3>
      <div className="mt-4 space-y-4">{children}</div>
      {error && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={`${saveClass} disabled:opacity-60`}>{busy ? 'Saving…' : saveLabel}</button>
        <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>Cancel</button>
      </div>
    </form>
  )
}
