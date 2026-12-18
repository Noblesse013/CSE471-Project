import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import BookingActions from '../components/BookingActions.jsx'
import LoadError from '../components/LoadError.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { BOOKING_FILTER_OPTIONS, BOOKING_STATUS_STYLES } from '../lib/bookings.js'
import { formatTaka } from '../lib/events.js'
import { SHIFT_LABELS } from '../lib/providers.js'

// UI STYLE: every colour, font and spacing of the vendor's bookings page.
const STYLES = {
  // UI STYLE: page width and padding.
  page: 'mx-auto max-w-4xl px-4 py-10',
  // UI STYLE: heading row (title + status filter), heading font and the grey intro line.
  header: 'flex flex-wrap items-center justify-between gap-3',
  title: 'text-2xl font-semibold text-gray-900',
  intro: 'mt-1 text-sm text-gray-600',
  select: 'rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-emerald-600 focus:outline-none',
  // UI STYLE: loading, empty and error messages.
  status: 'mt-6 text-sm text-gray-500',
  empty: 'mt-6 text-sm text-gray-600',
  errorWrap: 'mt-6',
  // UI STYLE: the list of booking cards; bookings waiting for the vendor get an amber border.
  list: 'mt-6 space-y-4',
  card: 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm',
  waitingCard: 'rounded-xl border-2 border-amber-300 bg-white p-5 shadow-sm',
  cardHeader: 'flex flex-wrap items-start justify-between gap-2',
  cardTitle: 'font-semibold text-gray-900',
  details: 'text-sm text-gray-600',
  body: 'mt-2 text-sm text-gray-700',
  // UI STYLE: the green price and the green "details and history" link.
  price: 'mt-2 font-semibold text-emerald-800',
  link: 'mt-3 inline-block text-sm font-medium text-emerald-700 hover:underline',
}

// /vendor/bookings (vendor): bookings for the vendor's own provider. Confirm or decline new ones,
// cancel with a reason, and mark them completed after the day.
export default function VendorBookingsPage() {
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)

  // Loads the vendor's bookings, optionally only one status.
  useEffect(() => {
    let active = true
    api(`/api/bookings${status ? `?status=${status}` : ''}`).then(
      ({ data }) => { if (active) { setRows(data); setError(null) } },
      (loadError) => active && setError(loadError),
    )
    return () => { active = false }
  }, [status, version])

  // Shows another status; the list says "Loading…" until it arrives.
  function changeStatus(value) {
    setRows(null)
    setStatus(value)
  }

  // Swaps one booking in the list after an action.
  const replace = (updated) => setRows((current) => current.map((b) => (b.id === updated.id ? updated : b)))

  return (
    <main className={STYLES.page}>
      <div className={STYLES.header}>
        <h1 className={STYLES.title}>Bookings</h1>
        <select aria-label="Show" value={status} onChange={(e) => changeStatus(e.target.value)} className={STYLES.select}>
          {BOOKING_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      <p className={STYLES.intro}>A booked day and shift is shown as busy on your calendar until it is cancelled.</p>

      {error && <div className={STYLES.errorWrap}><LoadError error={error} onRetry={() => setVersion((v) => v + 1)} what="your bookings" /></div>}
      {!rows && !error && <p className={STYLES.status}>Loading…</p>}
      {rows && rows.length === 0 && <p className={STYLES.empty}>No bookings here.</p>}
      {rows && rows.length > 0 && (
        <ul className={STYLES.list}>
          {rows.map((booking) => (
            <li key={booking.id} className={booking.status === 'pending' ? STYLES.waitingCard : STYLES.card}>
              <div className={STYLES.cardHeader}>
                <div>
                  <p className={STYLES.cardTitle}>{booking.host ? booking.host.name : 'A host'} · {booking.event.title || 'Event'}</p>
                  <p className={STYLES.details}>{booking.date} · {SHIFT_LABELS[booking.shift]} · {booking.guestCount} guests</p>
                </div>
                <StatusBadge status={booking.status} styles={BOOKING_STATUS_STYLES} />
              </div>
              <p className={STYLES.price}>{formatTaka(booking.price)}</p>
              {booking.notes && <p className={STYLES.body}>“{booking.notes}”</p>}
              <BookingActions booking={booking} role="vendor" onChange={replace} />
              <Link to={`/bookings/${booking.id}`} className={STYLES.link}>Details and history</Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
