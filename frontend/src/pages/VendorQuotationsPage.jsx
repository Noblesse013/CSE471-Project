import { useEffect, useState } from 'react'
import LoadError from '../components/LoadError.jsx'
import QuotationHistory from '../components/QuotationHistory.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { todayInDhaka } from '../lib/availability.js'
import { SHIFT_LABELS } from '../lib/providers.js'
import { MAX_NOTE, QUOTATION_STATUS_STYLES, STATUS_FILTER_OPTIONS, checkQuoteForm, priceText, vendorActions } from '../lib/quotations.js'

// UI STYLE: every colour, font and spacing of the vendor's quotation requests page.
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
  // UI STYLE: the list of request cards; requests waiting for the vendor get an amber border.
  list: 'mt-6 space-y-4',
  card: 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm',
  waitingCard: 'rounded-xl border-2 border-amber-300 bg-white p-5 shadow-sm',
  cardHeader: 'flex flex-wrap items-start justify-between gap-2',
  cardTitle: 'font-semibold text-gray-900',
  details: 'text-sm text-gray-600',
  body: 'mt-2 text-sm text-gray-700',
  // UI STYLE: the purple box showing what the host asked to change.
  requestNote: 'mt-3 rounded-md bg-purple-50 px-3 py-2 text-sm text-purple-900',
  // UI STYLE: the quote form layout, labels, inputs and field errors.
  quoteForm: 'mt-4 grid gap-3 sm:grid-cols-2',
  wide: 'sm:col-span-2',
  formButtonsWide: 'flex gap-2 sm:col-span-2',
  label: 'block text-sm font-medium text-gray-800',
  input: 'mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-emerald-600 focus:outline-none',
  fieldError: 'mt-1 text-sm text-red-600',
  error: 'mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700',
  // UI STYLE: the decline form.
  rejectForm: 'mt-4',
  formButtons: 'mt-2 flex gap-2',
  // UI STYLE: action buttons (green = send quote, white = cancel, red = decline).
  actions: 'mt-4 flex flex-wrap gap-2',
  primary: 'rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60',
  secondary: 'rounded-md border border-gray-300 bg-white px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-60',
  danger: 'rounded-md border border-red-200 bg-white px-4 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-60',
  // UI STYLE: the green "Show versions and history" toggle.
  toggle: 'mt-4 text-sm font-medium text-emerald-700 hover:underline',
  historyWrap: 'mt-3',
}

// /vendor/quotations (vendor): quotation requests for the vendor's own provider. Answer with a
// price (or a revised price), or decline.
export default function VendorQuotationsPage() {
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)

  // Loads the vendor's quotations, optionally only one status.
  useEffect(() => {
    let active = true
    api(`/api/quotations${status ? `?status=${status}` : ''}`).then(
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

  // Swaps one quotation in the list after an action.
  const replace = (updated) => setRows((current) => current.map((q) => (q.id === updated.id ? updated : q)))

  return (
    <main className={STYLES.page}>
      <div className={STYLES.header}>
        <h1 className={STYLES.title}>Quotation requests</h1>
        <select aria-label="Show" value={status} onChange={(e) => changeStatus(e.target.value)} className={STYLES.select}>
          {STATUS_FILTER_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      <p className={STYLES.intro}>Hosts ask for a price here. Each answer you send is a new version; the host approves one.</p>

      {error && <div className={STYLES.errorWrap}><LoadError error={error} onRetry={() => setVersion((v) => v + 1)} what="your quotation requests" /></div>}
      {!rows && !error && <p className={STYLES.status}>Loading…</p>}
      {rows && rows.length === 0 && <p className={STYLES.empty}>No quotation requests here.</p>}
      {rows && rows.length > 0 && (
        <ul className={STYLES.list}>
          {rows.map((quotation) => <VendorQuotationCard key={quotation.id} quotation={quotation} onChange={replace} />)}
        </ul>
      )}
    </main>
  )
}

// One request: what the host asked for, the latest version, and the vendor's buttons.
function VendorQuotationCard({ quotation, onChange }) {
  const [form, setForm] = useState(null) // 'quote' | 'reject'
  const [values, setValues] = useState({ price: '', inclusions: '', validUntil: '', note: '' })
  const [errors, setErrors] = useState({})
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [open, setOpen] = useState(false)
  const waiting = vendorActions(quotation).length > 0

  // Opens the quote form, starting from the latest version (or the package estimate).
  function startQuote() {
    const latest = quotation.latest
    const estimate = quotation.package && quotation.package.estimate != null ? String(quotation.package.estimate) : ''
    setValues({ price: latest ? String(latest.price) : estimate, inclusions: latest ? latest.inclusions.join(', ') : '', validUntil: '', note: '' })
    setErrors({})
    setForm('quote')
  }

  // Opens the decline form.
  function startReject() {
    setReason('')
    setForm('reject')
  }

  // Sends one action to the server and shows the updated quotation.
  async function act(path, body) {
    setBusy(true)
    setMessage(null)
    try {
      const { data } = await api(`/api/quotations/${quotation.id}/${path}`, { method: 'POST', body })
      onChange(data)
      setForm(null)
    } catch (actionError) {
      setMessage(actionError.message)
    } finally {
      setBusy(false)
    }
  }

  // Checks and sends the quote form.
  function submitQuote(e) {
    e.preventDefault()
    const { errors: found, body } = checkQuoteForm(values, { today: todayInDhaka(), eventDay: quotation.date })
    setErrors(found)
    if (body) act('quote', body)
  }

  // Sends the decline form, with the reason when one was typed.
  function submitReject(e) {
    e.preventDefault()
    act('reject', reason.trim() ? { reason: reason.trim() } : {})
  }

  // Returns a change handler for one field of the quote form.
  const change = (field) => (e) => setValues((current) => ({ ...current, [field]: e.target.value }))

  return (
    <li className={waiting ? STYLES.waitingCard : STYLES.card}>
      <div className={STYLES.cardHeader}>
        <div>
          <p className={STYLES.cardTitle}>{quotation.host ? quotation.host.name : 'A host'} · {quotation.event.title || 'Event'}</p>
          <p className={STYLES.details}>
            {quotation.date} · {SHIFT_LABELS[quotation.shift]} · {quotation.guestCount} guests
            {quotation.package && ` · ${quotation.package.name}`}
          </p>
        </div>
        <StatusBadge status={quotation.status} styles={QUOTATION_STATUS_STYLES} />
      </div>
      {quotation.notes && <p className={STYLES.body}>“{quotation.notes}”</p>}
      {quotation.latest && <p className={STYLES.body}>Your latest: <strong>{priceText(quotation)}</strong> (version {quotation.currentVersion})</p>}
      {quotation.status === 'revision_requested' && quotation.revisionRequestNote && (
        <p className={STYLES.requestNote}>The host asks: “{quotation.revisionRequestNote}”</p>
      )}

      {waiting && !form && (
        <div className={STYLES.actions}>
          <button type="button" onClick={startQuote} className={STYLES.primary}>{quotation.currentVersion ? 'Send a revised quote' : 'Send a quote'}</button>
          <button type="button" onClick={startReject} className={STYLES.danger}>Decline</button>
        </div>
      )}

      {form === 'quote' && (
        <form onSubmit={submitQuote} noValidate className={STYLES.quoteForm}>
          <div>
            <label htmlFor={`price-${quotation.id}`} className={STYLES.label}>Price (whole taka)</label>
            <input id={`price-${quotation.id}`} inputMode="numeric" value={values.price} onChange={change('price')} className={STYLES.input} />
            {errors.price && <p className={STYLES.fieldError}>{errors.price}</p>}
          </div>
          <div>
            <label htmlFor={`valid-${quotation.id}`} className={STYLES.label}>Valid until</label>
            <input id={`valid-${quotation.id}`} type="date" min={todayInDhaka()} max={quotation.date} value={values.validUntil} onChange={change('validUntil')} className={STYLES.input} />
            {errors.validUntil && <p className={STYLES.fieldError}>{errors.validUntil}</p>}
          </div>
          <div className={STYLES.wide}>
            <label htmlFor={`inc-${quotation.id}`} className={STYLES.label}>What is included (comma or one per line)</label>
            <textarea id={`inc-${quotation.id}`} rows={2} value={values.inclusions} onChange={change('inclusions')} className={STYLES.input} />
            {errors.inclusions && <p className={STYLES.fieldError}>{errors.inclusions}</p>}
          </div>
          <div className={STYLES.wide}>
            <label htmlFor={`qnote-${quotation.id}`} className={STYLES.label}>Note for the host (optional)</label>
            <textarea id={`qnote-${quotation.id}`} rows={2} maxLength={MAX_NOTE} value={values.note} onChange={change('note')} className={STYLES.input} />
            {errors.note && <p className={STYLES.fieldError}>{errors.note}</p>}
          </div>
          <div className={STYLES.formButtonsWide}>
            <button type="submit" disabled={busy} className={STYLES.primary}>{busy ? 'Sending…' : 'Send quote'}</button>
            <button type="button" disabled={busy} onClick={() => setForm(null)} className={STYLES.secondary}>Cancel</button>
          </div>
        </form>
      )}

      {form === 'reject' && (
        <form onSubmit={submitReject} className={STYLES.rejectForm}>
          <label htmlFor={`reason-${quotation.id}`} className={STYLES.label}>Reason (optional)</label>
          <textarea id={`reason-${quotation.id}`} rows={2} maxLength={MAX_NOTE} value={reason} onChange={(e) => setReason(e.target.value)} className={STYLES.input} />
          <div className={STYLES.formButtons}>
            <button type="submit" disabled={busy} className={STYLES.danger}>Decline request</button>
            <button type="button" disabled={busy} onClick={() => setForm(null)} className={STYLES.secondary}>Cancel</button>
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
