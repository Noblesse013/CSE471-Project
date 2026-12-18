import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import LoadError from '../components/LoadError.jsx'
import QuotationHistory from '../components/QuotationHistory.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { CATEGORY_LABELS, PROVIDER_CATEGORIES, SHIFT_LABELS } from '../lib/providers.js'
import { MAX_NOTE, QUOTATION_STATUS_STYLES, cheapestOpenId, hostActions, priceText, sortByPrice } from '../lib/quotations.js'

// UI STYLE: every colour, font and spacing of the host's quotation comparison page.
const STYLES = {
  // UI STYLE: page width and padding.
  page: 'mx-auto max-w-5xl px-4 py-10',
  // UI STYLE: page heading font and size, and the grey intro line.
  title: 'text-2xl font-semibold text-gray-900',
  intro: 'mt-1 text-sm text-gray-600',
  // UI STYLE: green success notice and red action error.
  notice: 'mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800',
  error: 'mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700',
  // UI STYLE: the filter row (event and kind pickers).
  filters: 'mt-6 flex flex-wrap gap-3',
  filterLabel: 'text-sm text-gray-700',
  filterText: 'mr-2',
  select: 'rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-emerald-600 focus:outline-none',
  // UI STYLE: loading, empty and error messages under the filters.
  status: 'mt-6 text-sm text-gray-500',
  empty: 'mt-6 text-sm text-gray-600',
  errorWrap: 'mt-6',
  // UI STYLE: the grid of quotation cards (two columns on wider screens).
  grid: 'mt-6 grid gap-4 md:grid-cols-2',
  // UI STYLE: one quotation card; the cheapest open quote gets a green border and tag.
  card: 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm',
  cheapestCard: 'rounded-xl border-2 border-emerald-500 bg-white p-5 shadow-sm',
  cheapestTag: 'rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white',
  cardHeader: 'flex flex-wrap items-start justify-between gap-2',
  badges: 'flex items-center gap-2',
  providerName: 'font-semibold text-gray-900 hover:underline',
  // UI STYLE: small grey text (category, version, validity).
  muted: 'text-xs text-gray-500',
  details: 'text-sm text-gray-600',
  // UI STYLE: the big green price on each card.
  price: 'mt-3 text-xl font-semibold text-emerald-800',
  approved: 'mt-2 text-sm text-emerald-800',
  // UI STYLE: the "included" chips.
  chipList: 'mt-2 flex flex-wrap gap-1.5',
  chip: 'rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700',
  // UI STYLE: the row of action buttons and their colours (green = approve, white = other, red = reject/withdraw).
  actions: 'mt-4 flex flex-wrap gap-2',
  primary: 'rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60',
  secondary: 'rounded-md border border-gray-300 bg-white px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-60',
  danger: 'rounded-md border border-red-200 bg-white px-4 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-60',
  // UI STYLE: the note form under a card (revision request, rejection, withdrawal).
  noteForm: 'mt-4',
  label: 'block text-sm font-medium text-gray-800',
  textarea: 'mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-emerald-600 focus:outline-none',
  formButtons: 'mt-2 flex gap-2',
  // UI STYLE: green text links, and the "Show versions and history" toggle.
  link: 'text-sm font-medium text-emerald-700 hover:underline',
  toggle: 'mt-4 text-sm font-medium text-emerald-700 hover:underline',
  historyWrap: 'mt-3',
}

const CATEGORY_OPTIONS = [{ value: '', label: 'All kinds' }, ...PROVIDER_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))]

// /quotations?event=ID (host): compare the quotations for one event side by side, cheapest first,
// ask for revisions, approve the latest version, reject or withdraw.
export default function HostQuotationsPage() {
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const eventId = params.get('event') || ''
  const category = params.get('category') || ''
  const [events, setEvents] = useState(null)
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)
  const notice = location.state && location.state.notice

  // Loads the host's events for the picker.
  useEffect(() => {
    let active = true
    api('/api/events').then(({ data }) => active && setEvents(data), (loadError) => active && setError(loadError))
    return () => { active = false }
  }, [])

  // Loads the quotations for the chosen event (or all of the host's quotations).
  useEffect(() => {
    let active = true
    const query = new URLSearchParams()
    if (eventId) query.set('event', eventId)
    if (category) query.set('category', category)
    api(`/api/quotations?${query}`).then(
      ({ data }) => { if (active) { setRows(data); setError(null) } },
      (loadError) => active && setError(loadError),
    )
    return () => { active = false }
  }, [eventId, category, version])

  // Changes one filter in the address bar (event or category).
  function setFilter(key, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setRows(null)
    setParams(next)
  }

  // Swaps one quotation in the list after an action.
  const replace = (updated) => setRows((current) => current.map((q) => (q.id === updated.id ? updated : q)))

  const sorted = rows ? sortByPrice(rows) : null
  const cheapest = rows ? cheapestOpenId(rows) : null

  return (
    <main className={STYLES.page}>
      <h1 className={STYLES.title}>Quotations</h1>
      <p className={STYLES.intro}>Compare what vendors offered for your event. Find vendors on the <Link to="/vendors" className={STYLES.link}>vendors page</Link> and ask them for a quote.</p>
      {notice && <p role="status" className={STYLES.notice}>{notice}</p>}

      <div className={STYLES.filters}>
        <label className={STYLES.filterLabel}>
          <span className={STYLES.filterText}>Event</span>
          <select value={eventId} onChange={(e) => setFilter('event', e.target.value)} className={STYLES.select}>
            <option value="">All my events</option>
            {(events || []).map((event) => <option key={event._id} value={event._id}>{event.title}</option>)}
          </select>
        </label>
        <label className={STYLES.filterLabel}>
          <span className={STYLES.filterText}>Kind</span>
          <select value={category} onChange={(e) => setFilter('category', e.target.value)} className={STYLES.select}>
            {CATEGORY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      </div>

      {error && <div className={STYLES.errorWrap}><LoadError error={error} onRetry={() => setVersion((v) => v + 1)} what="your quotations" /></div>}
      {!rows && !error && <p className={STYLES.status}>Loading…</p>}
      {sorted && sorted.length === 0 && <p className={STYLES.empty}>No quotations here yet.</p>}
      {sorted && sorted.length > 0 && (
        <ul className={STYLES.grid}>
          {sorted.map((quotation) => (
            <QuotationCard key={quotation.id} quotation={quotation} cheapest={quotation.id === cheapest} onChange={replace} />
          ))}
        </ul>
      )}
    </main>
  )
}

// One quotation in the comparison: price, what is included, status, and the host's buttons.
function QuotationCard({ quotation, cheapest, onChange }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(null) // 'revise' | 'reject' | 'withdraw'
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const navigate = useNavigate()
  const actions = hostActions(quotation)
  const latest = quotation.latest

  // Sends one action to the server and shows the updated quotation.
  async function act(path, body) {
    setBusy(true)
    setMessage(null)
    try {
      const { data } = await api(`/api/quotations/${quotation.id}/${path}`, { method: 'POST', body })
      onChange(data)
      setForm(null)
      setNote('')
    } catch (actionError) {
      setMessage(actionError.message)
    } finally {
      setBusy(false)
    }
  }

  // Approves the latest version after the host confirms.
  function approve() {
    if (window.confirm(`Approve version ${quotation.currentVersion} for ${priceText(quotation)}? This locks the quotation.`)) {
      act('approve', { version: quotation.currentVersion })
    }
  }

  // Books the approved quotation at its approved price, then opens the new booking (#101 phase B).
  async function book() {
    if (!window.confirm(`Book ${quotation.provider.name} on ${quotation.date} for ${priceText(quotation)}?`)) return
    setBusy(true)
    setMessage(null)
    try {
      const { data } = await api('/api/bookings', { method: 'POST', body: { quotationId: quotation.id } })
      navigate(`/bookings/${data.id}`)
    } catch (bookError) {
      setMessage(bookError.message)
      setBusy(false)
    }
  }

  // Sends the open note form (revision request, rejection or withdrawal).
  function submitNote(e) {
    e.preventDefault()
    if (form === 'revise' && !note.trim()) {
      setMessage('Say what you would like changed.')
      return
    }
    const path = form === 'revise' ? 'revision-request' : form
    act(path, form === 'revise' ? { note: note.trim() } : note.trim() ? { reason: note.trim() } : {})
  }

  // Closes the note form without sending it.
  function closeForm() {
    setForm(null)
    setMessage(null)
  }

  return (
    <li className={cheapest ? STYLES.cheapestCard : STYLES.card}>
      <div className={STYLES.cardHeader}>
        <div>
          <Link to={`/providers/${quotation.provider.id}`} className={STYLES.providerName}>{quotation.provider.name}</Link>
          <p className={STYLES.muted}>{CATEGORY_LABELS[quotation.category] || quotation.category} · {quotation.event.title}</p>
        </div>
        <div className={STYLES.badges}>
          {cheapest && <span className={STYLES.cheapestTag}>Cheapest</span>}
          <StatusBadge status={quotation.status} styles={QUOTATION_STATUS_STYLES} />
        </div>
      </div>

      <p className={STYLES.price}>{priceText(quotation)}</p>
      <p className={STYLES.details}>
        {quotation.date} · {SHIFT_LABELS[quotation.shift]} · {quotation.guestCount} guests
        {quotation.package && ` · ${quotation.package.name}`}
      </p>
      {latest && <p className={STYLES.muted}>Version {latest.version}, valid until {latest.validUntil}</p>}
      {latest && latest.inclusions.length > 0 && (
        <ul className={STYLES.chipList} aria-label="Included">
          {latest.inclusions.map((item) => <li key={item} className={STYLES.chip}>{item}</li>)}
        </ul>
      )}
      {quotation.approvedAt && <p className={STYLES.approved}>Approved {formatDhaka(quotation.approvedAt, { dateStyle: 'medium', timeStyle: 'short' })}</p>}
      {quotation.status === 'approved' && (
        <div className={STYLES.actions}>
          <button type="button" disabled={busy} onClick={book} className={STYLES.primary}>Book now</button>
        </div>
      )}

      {actions.length > 0 && !form && (
        <div className={STYLES.actions}>
          {actions.includes('approve') && <button type="button" disabled={busy} onClick={approve} className={STYLES.primary}>Approve version {quotation.currentVersion}</button>}
          {actions.includes('revise') && <button type="button" disabled={busy} onClick={() => setForm('revise')} className={STYLES.secondary}>Ask for a revision</button>}
          {actions.includes('reject') && <button type="button" disabled={busy} onClick={() => setForm('reject')} className={STYLES.danger}>Reject</button>}
          {actions.includes('withdraw') && <button type="button" disabled={busy} onClick={() => setForm('withdraw')} className={STYLES.danger}>Withdraw</button>}
        </div>
      )}

      {form && (
        <form onSubmit={submitNote} className={STYLES.noteForm}>
          <label htmlFor={`note-${quotation.id}`} className={STYLES.label}>{form === 'revise' ? 'What should change?' : 'Reason (optional)'}</label>
          <textarea id={`note-${quotation.id}`} rows={2} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} className={STYLES.textarea} />
          <div className={STYLES.formButtons}>
            <button type="submit" disabled={busy} className={form === 'revise' ? STYLES.primary : STYLES.danger}>
              {form === 'revise' ? 'Send revision request' : form === 'reject' ? 'Reject quotation' : 'Withdraw request'}
            </button>
            <button type="button" disabled={busy} onClick={closeForm} className={STYLES.secondary}>Cancel</button>
          </div>
        </form>
      )}
      {message && <p role="alert" className={STYLES.error}>{message}</p>}

      <button type="button" onClick={() => setOpen((v) => !v)} className={STYLES.toggle} aria-expanded={open}>
        {open ? 'Hide versions and history' : 'Show versions and history'}
      </button>
      {open && <div className={STYLES.historyWrap}><QuotationHistory quotation={quotation} /></div>}
    </li>
  )
}
