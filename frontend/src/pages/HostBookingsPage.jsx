import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import LoadError from '../components/LoadError.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { BOOKING_FILTER_OPTIONS, BOOKING_STATUS_STYLES } from '../lib/bookings.js'
import { formatTaka } from '../lib/events.js'
import { CATEGORY_LABELS, SHIFT_LABELS } from '../lib/providers.js'

// UI STYLE: every colour, font and spacing of the host's bookings list.
const STYLES = {
  // UI STYLE: page width and padding.
  page: 'mx-auto max-w-4xl px-4 py-10',
  // UI STYLE: heading row (title + status filter), heading font and the grey intro line.
  header: 'flex flex-wrap items-center justify-between gap-3',
  title: 'text-2xl font-semibold text-gray-900',
  intro: 'mt-1 text-sm text-gray-600',
  select: 'rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-emerald-600 focus:outline-none',
  // UI STYLE: green success notice after a booking was made.
  notice: 'mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800',
  // UI STYLE: loading, empty and error messages.
  status: 'mt-6 text-sm text-gray-500',
  empty: 'mt-6 text-sm text-gray-600',
  errorWrap: 'mt-6',
  // UI STYLE: the list of booking cards, each a white rounded box that turns grey on hover.
  list: 'mt-6 space-y-3',
  card: 'block rounded-xl border border-gray-200 bg-white p-5 shadow-sm hover:bg-gray-50',
  cardHeader: 'flex flex-wrap items-start justify-between gap-2',
  cardTitle: 'font-semibold text-gray-900',
  details: 'text-sm text-gray-600',
  // UI STYLE: the green price on each card.
  price: 'mt-2 font-semibold text-emerald-800',
  // UI STYLE: green text links.
  link: 'font-medium text-emerald-700 hover:underline',
}

// /bookings (host): the host's own bookings, newest first, each opening its details page.
export default function HostBookingsPage() {
  const location = useLocation()
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)
  const notice = location.state && location.state.notice

  // Loads the host's bookings, optionally only one status.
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

  return (
    <main className={STYLES.page}>
      <div className={STYLES.header}>
        <h1 className={STYLES.title}>My bookings</h1>
        <select aria-label="Show" value={status} onChange={(e) => changeStatus(e.target.value)} className={STYLES.select}>
          {BOOKING_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      <p className={STYLES.intro}>Book a vendor from an approved quote on the <Link to="/quotations" className={STYLES.link}>quotations page</Link>.</p>
      {notice && <p role="status" className={STYLES.notice}>{notice}</p>}

      {error && <div className={STYLES.errorWrap}><LoadError error={error} onRetry={() => setVersion((v) => v + 1)} what="your bookings" /></div>}
      {!rows && !error && <p className={STYLES.status}>Loading…</p>}
      {rows && rows.length === 0 && <p className={STYLES.empty}>No bookings here yet.</p>}
      {rows && rows.length > 0 && (
        <ul className={STYLES.list}>
          {rows.map((booking) => (
            <li key={booking.id}>
              <Link to={`/bookings/${booking.id}`} className={STYLES.card}>
                <div className={STYLES.cardHeader}>
                  <div>
                    <p className={STYLES.cardTitle}>{booking.provider.name} · {booking.event.title}</p>
                    <p className={STYLES.details}>
                      {CATEGORY_LABELS[booking.category] || booking.category} · {booking.date} · {SHIFT_LABELS[booking.shift]} · {booking.guestCount} guests
                    </p>
                  </div>
                  <StatusBadge status={booking.status} styles={BOOKING_STATUS_STYLES} />
                </div>
                <p className={STYLES.price}>{formatTaka(booking.price)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
