import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import LoadError from '../components/LoadError.jsx'
import MonthCalendar from '../components/MonthCalendar.jsx'
import { api } from '../lib/api.js'
import { addMonths, todayInDhaka, useMonthAvailability } from '../lib/availability.js'
import { useMyProvider } from '../lib/myProvider.js'
import { SHIFT_LABELS } from '../lib/providers.js'

const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

// One shift's times and on/off switch, saved on its own (PUT .../availability/shifts/:shift).
function ShiftRow({ providerId, shift, onSaved }) {
  const [values, setValues] = useState({ startTime: shift.startTime, endTime: shift.endTime, isAvailable: shift.isAvailable })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const changed = values.startTime !== shift.startTime || values.endTime !== shift.endTime || values.isAvailable !== shift.isAvailable
  const set = (field, value) => {
    setValues((current) => ({ ...current, [field]: value }))
    setError('')
    setSaved(false)
  }

  async function save(event) {
    event.preventDefault()
    if (!values.startTime || !values.endTime) return setError('Enter both times.')
    if (toMinutes(values.endTime) <= toMinutes(values.startTime)) return setError('The end must be after the start.')
    setSaving(true)
    try {
      const { data } = await api(`/api/providers/${providerId}/availability/shifts/${shift.name}`, { method: 'PUT', body: values })
      onSaved(data)
      setSaved(true)
    } catch (saveError) {
      setError(saveError.message) // e.g. SHIFT_OVERLAP with the other shift's times
    } finally {
      setSaving(false)
    }
  }

  const label = SHIFT_LABELS[shift.name] || shift.name
  const input = 'rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900 shadow-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-gray-100'
  return (
    <form onSubmit={save} noValidate className="py-3">
      <fieldset disabled={saving} className="flex flex-wrap items-center gap-3">
        <legend className="sr-only">{label} shift</legend>
        <span className="w-24 font-medium text-gray-900">{label}</span>
        <label className="text-sm text-gray-700">
          <span className="sr-only">{label} starts</span>
          <input type="time" value={values.startTime} onChange={(e) => set('startTime', e.target.value)} className={input} />
        </label>
        <span aria-hidden="true" className="text-gray-500">–</span>
        <label className="text-sm text-gray-700">
          <span className="sr-only">{label} ends</span>
          <input type="time" value={values.endTime} onChange={(e) => set('endTime', e.target.value)} className={input} />
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={values.isAvailable} onChange={(e) => set('isAvailable', e.target.checked)} />
          Open
        </label>
        <button
          type="submit"
          disabled={!changed}
          className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        {saved && !changed && <span role="status" className="text-sm text-emerald-700">Saved</span>}
      </fieldset>
      {error && <p role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
    </form>
  )
}

// /vendor/availability (#18): the vendor's own calendar. Click a future day to block or unblock it;
// past days can't change. Shift times below apply to every day. Hosts see free/busy only, never reasons.
export default function VendorAvailabilityPage() {
  const { provider, missing, error, reload } = useMyProvider()
  const today = todayInDhaka()
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const [reason, setReason] = useState('')
  const [savingDate, setSavingDate] = useState(null)
  const [message, setMessage] = useState(null) // { kind: 'error' | 'success', text }
  const availability = useMonthAvailability(provider && provider._id, month)
  const { data } = availability

  async function toggleDay(date) {
    const blocked = data.blackoutDates.some((b) => b.date === date)
    setSavingDate(date)
    setMessage(null)
    try {
      const base = `/api/providers/${provider._id}/availability/blackout-dates`
      if (blocked) await api(`${base}/${date}`, { method: 'DELETE' })
      else await api(base, { method: 'POST', body: { date, reason: reason.trim() } })
      setMessage({ kind: 'success', text: `${date} is now ${blocked ? 'open again' : 'blocked'}.` })
      availability.reload()
    } catch (toggleError) {
      setMessage({ kind: 'error', text: toggleError.message })
    } finally {
      setSavingDate(null)
    }
  }

  const back = <Link to="/dashboard/vendor" className="text-sm text-emerald-700 hover:underline">← Dashboard</Link>

  if (missing) return <Navigate to="/vendor/profile/new" replace />
  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        {back}
        <div className="mt-4"><LoadError error={error} onRetry={reload} what="your profile" /></div>
      </main>
    )
  }
  if (!provider) return <main className="mx-auto max-w-3xl px-4 py-10 text-gray-500">Loading…</main>

  const blocked = data ? Object.fromEntries(data.blackoutDates.map((b) => [b.date, b.reason])) : {}

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      {back}
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Availability</h1>
      <p className="mt-1 text-sm text-gray-600">
        Click a day to block it (busy) or open it again. Hosts see green for free and grey for busy, never your reasons.
      </p>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <label htmlFor="reason" className="block text-sm font-medium text-gray-800">Reason for days you block (optional, only you see it)</label>
          <input
            id="reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Private event, maintenance"
            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100"
          />
        </div>
        {message && (
          <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mb-3 rounded-md px-3 py-2 text-sm ${message.kind === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>
            {message.text}
          </p>
        )}
        {availability.error && <div className="mb-3"><LoadError error={availability.error} onRetry={availability.reload} what="this month" /></div>}
        <MonthCalendar
          month={month}
          onMonthChange={(next) => { setMonth(next); setMessage(null) }}
          minMonth={thisMonth}
          maxMonth={addMonths(thisMonth, 12)}
          calendar={data && data.calendar}
          today={(data && data.today) || today}
          blocked={blocked}
          onDayClick={toggleDay}
          savingDate={savingDate}
          loading={availability.loading}
        />
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-gray-900">Shift times</h2>
        <p className="text-sm text-gray-600">The same every day. A shift that is not open is busy on every day. Shifts can&apos;t overlap.</p>
        {data ? (
          <div className="mt-2 divide-y divide-gray-100">
            {data.shifts.map((shift) => (
              <ShiftRow
                key={shift.name}
                providerId={provider._id}
                shift={shift}
                onSaved={() => availability.reload()}
              />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-gray-500">Loading…</p>
        )}
      </section>
    </main>
  )
}
