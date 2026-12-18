import { useState } from 'react'
import { api } from '../lib/api.js'
import { todayInDhaka } from '../lib/availability.js'
import { MAX_NOTE, bookingActions, reasonError } from '../lib/bookings.js'
import { formatTaka } from '../lib/events.js'

// UI STYLE: every colour, font and spacing of the booking buttons and the reason form.
const STYLES = {
  // UI STYLE: the row of buttons (green = confirm/complete, red = decline/cancel, white = close).
  actions: 'mt-4 flex flex-wrap gap-2',
  primary: 'rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60',
  secondary: 'rounded-md border border-gray-300 bg-white px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-60',
  danger: 'rounded-md border border-red-200 bg-white px-4 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-60',
  // UI STYLE: the reason form under the buttons, its label, box and field error.
  form: 'mt-4',
  label: 'block text-sm font-medium text-gray-800',
  textarea: 'mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-emerald-600 focus:outline-none',
  formButtons: 'mt-2 flex gap-2',
  // UI STYLE: red message when the server refuses the action.
  error: 'mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700',
}

const REASON_LABELS = { decline: 'Why are you declining?', cancel: 'Why are you cancelling?' }

// Confirm, decline, cancel and complete buttons for one booking, as allowed for this role today.
// Decline and cancel ask for a reason first. `onChange` gets the updated booking from the server.
export default function BookingActions({ booking, role, onChange }) {
  const [form, setForm] = useState(null) // 'decline' | 'cancel'
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const actions = bookingActions(booking, role, todayInDhaka())

  // Sends one action to the server and passes the updated booking up.
  async function act(path, body) {
    setBusy(true)
    setMessage(null)
    try {
      const { data } = await api(`/api/bookings/${booking.id}/${path}`, { method: 'POST', body })
      onChange(data)
      setForm(null)
      setReason('')
    } catch (actionError) {
      setMessage(actionError.message)
    } finally {
      setBusy(false)
    }
  }

  // Confirms a pending booking after the vendor agrees.
  function confirm() {
    if (window.confirm(`Confirm ${booking.date} (${booking.shift}) for ${formatTaka(booking.price)}?`)) act('confirm')
  }

  // Marks a confirmed booking as completed after its day.
  function complete() {
    if (window.confirm('Mark this booking as completed?')) act('complete')
  }

  // Opens the reason form for a decline or cancellation.
  function openForm(kind) {
    setReason('')
    setMessage(null)
    setForm(kind)
  }

  // Checks the reason and sends the decline or cancellation.
  function submitReason(e) {
    e.preventDefault()
    const problem = reasonError(reason)
    if (problem) {
      setMessage(problem)
      return
    }
    act(form, { reason: reason.trim() })
  }

  if (!actions.length) return null

  return (
    <div>
      {!form && (
        <div className={STYLES.actions}>
          {actions.includes('confirm') && <button type="button" disabled={busy} onClick={confirm} className={STYLES.primary}>Confirm</button>}
          {actions.includes('complete') && <button type="button" disabled={busy} onClick={complete} className={STYLES.primary}>Mark completed</button>}
          {actions.includes('decline') && <button type="button" disabled={busy} onClick={() => openForm('decline')} className={STYLES.danger}>Decline</button>}
          {actions.includes('cancel') && <button type="button" disabled={busy} onClick={() => openForm('cancel')} className={STYLES.danger}>Cancel booking</button>}
        </div>
      )}
      {form && (
        <form onSubmit={submitReason} className={STYLES.form}>
          <label htmlFor={`reason-${booking.id}`} className={STYLES.label}>{REASON_LABELS[form]}</label>
          <textarea id={`reason-${booking.id}`} rows={2} maxLength={MAX_NOTE} value={reason} onChange={(e) => setReason(e.target.value)} className={STYLES.textarea} />
          <div className={STYLES.formButtons}>
            <button type="submit" disabled={busy} className={STYLES.danger}>{form === 'decline' ? 'Decline booking' : 'Cancel booking'}</button>
            <button type="button" disabled={busy} onClick={() => setForm(null)} className={STYLES.secondary}>Keep it</button>
          </div>
        </form>
      )}
      {message && <p role="alert" className={STYLES.error}>{message}</p>}
    </div>
  )
}
