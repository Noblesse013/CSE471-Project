import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import BookingActions from '../components/BookingActions.jsx'
import BookingReviewForm from '../components/BookingReviewForm.jsx'
import BookingTimeline from '../components/BookingTimeline.jsx'
import LoadError from '../components/LoadError.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { BOOKING_STATUS_STYLES, canPayDeposit, depositText } from '../lib/bookings.js'
import { formatDhaka, formatTaka } from '../lib/events.js'
import { CATEGORY_LABELS, SHIFT_LABELS } from '../lib/providers.js'

// UI STYLE: every colour, font and spacing of the booking details page.
const STYLES = {
  // UI STYLE: page width and padding, and the green "back" link.
  page: 'mx-auto max-w-3xl px-4 py-10',
  back: 'text-sm font-medium text-emerald-700 hover:underline',
  // UI STYLE: heading row (provider name + status), heading font and grey sub line.
  header: 'mt-4 flex flex-wrap items-start justify-between gap-3',
  title: 'text-2xl font-semibold text-gray-900',
  sub: 'mt-1 text-sm text-gray-600',
  // UI STYLE: loading and error messages.
  status: 'mt-6 text-sm text-gray-500',
  errorWrap: 'mt-6',
  // UI STYLE: the white details box and its two-column list of facts.
  card: 'mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm',
  facts: 'grid gap-3 text-sm sm:grid-cols-2',
  term: 'text-xs uppercase tracking-wide text-gray-500',
  value: 'text-gray-900',
  // UI STYLE: the big green price.
  price: 'text-xl font-semibold text-emerald-800',
  // UI STYLE: the host's notes and the red cancellation box.
  notes: 'mt-4 text-sm text-gray-700',
  cancelled: 'mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800',
  // UI STYLE: the "History" section heading and spacing.
  section: 'mt-8',
  heading: 'mb-3 text-sm font-semibold text-gray-800',
  // UI STYLE: the green "Pay deposit" button and the red checkout error.
  payButton: 'mt-4 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60',
  payError: 'mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700',
}

// /bookings/:id (host or vendor; admins read only): one booking's details, its buttons and the
// full history timeline. The server answers 404 for someone else's booking.
export default function BookingDetailsPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const [booking, setBooking] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)
  const [paying, setPaying] = useState(false)
  const [payError, setPayError] = useState(null)
  const backTo = user.role === 'vendor' ? '/vendor/bookings' : '/bookings'

  // Loads the booking.
  useEffect(() => {
    let active = true
    api(`/api/bookings/${id}`).then(
      ({ data }) => { if (active) { setBooking(data); setError(null) } },
      (loadError) => active && setError(loadError),
    )
    return () => { active = false }
  }, [id, version])

  // Opens the sandbox payment page for the deposit; the server works out the amount.
  async function payDeposit() {
    setPaying(true)
    setPayError(null)
    try {
      const { data } = await api(`/api/bookings/${id}/deposit`, { method: 'POST' })
      window.location.assign(data.url)
    } catch (depositError) {
      setPayError(depositError.message)
      setPaying(false)
    }
  }

  return (
    <main className={STYLES.page}>
      {user.role !== 'admin' && <Link to={backTo} className={STYLES.back}>← All bookings</Link>}
      {error && <div className={STYLES.errorWrap}><LoadError error={error} onRetry={() => setVersion((v) => v + 1)} what="this booking" /></div>}
      {!booking && !error && <p className={STYLES.status}>Loading…</p>}
      {booking && (
        <>
          <div className={STYLES.header}>
            <div>
              <h1 className={STYLES.title}>{booking.provider.name}</h1>
              <p className={STYLES.sub}>{CATEGORY_LABELS[booking.category] || booking.category} for {booking.event.title}</p>
            </div>
            <StatusBadge status={booking.status} styles={BOOKING_STATUS_STYLES} />
          </div>

          <section className={STYLES.card}>
            <dl className={STYLES.facts}>
              <div><dt className={STYLES.term}>Price</dt><dd className={STYLES.price}>{formatTaka(booking.price)}</dd></div>
              <div><dt className={STYLES.term}>Day and shift</dt><dd className={STYLES.value}>{booking.date} · {SHIFT_LABELS[booking.shift]}</dd></div>
              <div><dt className={STYLES.term}>Guests</dt><dd className={STYLES.value}>{booking.guestCount}</dd></div>
              <div>
                <dt className={STYLES.term}>Based on</dt>
                <dd className={STYLES.value}>
                  {booking.quotation ? `Approved quote, version ${booking.quotationVersion}` : booking.package ? `Package: ${booking.package.name}` : '—'}
                </dd>
              </div>
              {booking.host && <div><dt className={STYLES.term}>Host</dt><dd className={STYLES.value}>{booking.host.name}</dd></div>}
              {(booking.deposit || canPayDeposit(booking, user.role)) && <div><dt className={STYLES.term}>Deposit</dt><dd className={STYLES.value}>{depositText(booking)}</dd></div>}
              <div><dt className={STYLES.term}>Requested</dt><dd className={STYLES.value}>{formatDhaka(booking.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>
            </dl>
            {booking.notes && <p className={STYLES.notes}>“{booking.notes}”</p>}
            {booking.cancellation && (
              <p className={STYLES.cancelled}>
                Cancelled by {booking.cancellation.by ? booking.cancellation.by.name : `the ${booking.cancellation.role}`} on {formatDhaka(booking.cancellation.at, { dateStyle: 'medium', timeStyle: 'short' })}: “{booking.cancellation.reason}”
              </p>
            )}
            {canPayDeposit(booking, user.role) && (
              <button type="button" disabled={paying} onClick={payDeposit} className={STYLES.payButton}>
                {paying ? 'Opening payment…' : `Pay deposit (${formatTaka(booking.depositDue)})`}
              </button>
            )}
            {payError && <p role="alert" className={STYLES.payError}>{payError}</p>}
            {user.role !== 'admin' && <BookingActions booking={booking} role={user.role} onChange={setBooking} />}
          </section>

          {booking.status === 'completed' && <BookingReviewForm booking={booking} canWrite={user.role === 'host'} />}

          <section className={STYLES.section}>
            <h2 className={STYLES.heading}>History</h2>
            <BookingTimeline history={booking.history} />
          </section>
        </>
      )}
    </main>
  )
}
