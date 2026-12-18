import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import FormField from '../components/FormField.jsx'
import LoadError from '../components/LoadError.jsx'
import SelectField from '../components/SelectField.jsx'
import { api } from '../lib/api.js'
import { todayInDhaka } from '../lib/availability.js'
import { LOCKED_STATUSES, formatDhaka } from '../lib/events.js'
import { SHIFT_LABELS, packagePriceLabel } from '../lib/providers.js'
import { MAX_NOTE, checkRequestForm } from '../lib/quotations.js'

// UI STYLE: every colour, font and spacing of the "Request a quotation" page.
const STYLES = {
  // UI STYLE: page width and padding; the loading state uses grey text.
  page: 'mx-auto max-w-2xl px-4 py-10',
  loading: 'mx-auto max-w-2xl px-4 py-10 text-gray-500',
  // UI STYLE: the green "← Back" link.
  back: 'text-sm text-emerald-700 hover:underline',
  // UI STYLE: page heading font and size, and the grey intro line.
  title: 'mt-2 text-2xl font-semibold text-gray-900',
  intro: 'mt-1 text-sm text-gray-600',
  // UI STYLE: the white form card.
  card: 'mt-6 space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm',
  // UI STYLE: date, shift and guests side by side on wider screens.
  row: 'grid gap-4 sm:grid-cols-3',
  // UI STYLE: label, textarea and error text of the notes field (matches FormField).
  label: 'block text-sm font-medium text-gray-800',
  textarea: 'mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100',
  fieldError: 'mt-1 text-sm text-red-600',
  // UI STYLE: red box for a failed request, and spacing above a load error.
  error: 'rounded-md bg-red-50 px-4 py-3 text-sm text-red-700',
  errorWrap: 'mt-4',
  // UI STYLE: the green "Request quotation" button.
  submit: 'rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60',
  // UI STYLE: the "create an event first" message and its link.
  empty: 'mt-6 text-sm text-gray-700',
  link: 'font-medium text-emerald-700 hover:underline',
}

const SHIFT_OPTIONS = Object.entries(SHIFT_LABELS).map(([value, label]) => ({ value, label }))

// /quotations/new?provider=ID (host): ask one vendor for a price for one of the host's events.
export default function RequestQuotationPage() {
  const [params] = useSearchParams()
  const providerId = params.get('provider') || ''
  const navigate = useNavigate()
  const [provider, setProvider] = useState(null)
  const [events, setEvents] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [values, setValues] = useState({ eventId: '', packageId: '', date: '', shift: 'evening', guestCount: '', notes: '' })
  const [errors, setErrors] = useState({})
  const [saveError, setSaveError] = useState(null)
  const [saving, setSaving] = useState(false)

  // Loads the vendor and the host's upcoming events that can still get quotations.
  useEffect(() => {
    let active = true
    Promise.all([api(`/api/providers/${providerId}`), api('/api/events?when=upcoming')]).then(
      ([providerRes, eventsRes]) => {
        if (!active) return
        setProvider(providerRes.data)
        setEvents(eventsRes.data.filter((event) => !LOCKED_STATUSES.includes(event.status)))
      },
      (error) => active && setLoadError(error),
    )
    return () => { active = false }
  }, [providerId])

  // Updates one form field and clears its error.
  function change(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  // Picking an event fills in its guest count and Dhaka date as a starting point.
  function chooseEvent(eventId) {
    const event = events.find((e) => e._id === eventId)
    change('eventId', eventId)
    if (event) {
      setValues((current) => ({
        ...current,
        guestCount: current.guestCount || String(event.guestCount),
        date: current.date || new Date(event.eventDate).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }),
      }))
    }
  }

  // Checks the form and sends the request; goes to the comparison page when it worked.
  async function submit(e) {
    e.preventDefault()
    setSaveError(null)
    const { errors: found, body } = checkRequestForm({ ...values, providerId }, { today: todayInDhaka() })
    setErrors(found)
    if (!body) return
    setSaving(true)
    try {
      await api('/api/quotations', { method: 'POST', body })
      navigate(`/quotations?event=${body.eventId}`, { state: { notice: `Quotation requested from ${provider.name}.` } })
    } catch (error) {
      setSaveError(error.message)
      setSaving(false)
    }
  }

  const back = <Link to={providerId ? `/providers/${providerId}` : '/vendors'} className={STYLES.back}>← Back to the vendor</Link>
  if (loadError) return <main className={STYLES.page}>{back}<div className={STYLES.errorWrap}><LoadError error={loadError} what="this vendor" /></div></main>
  if (!provider || !events) return <main className={STYLES.loading}>Loading…</main>

  const packages = provider.packages.filter((p) => p.isActive !== false)
  return (
    <main className={STYLES.page}>
      {back}
      <h1 className={STYLES.title}>Request a quotation from {provider.name}</h1>
      <p className={STYLES.intro}>The vendor replies with a price. You can compare quotes and ask for changes before approving one.</p>

      {events.length === 0 ? (
        <p className={STYLES.empty}>
          You need an upcoming event first. <Link to="/events/new" className={STYLES.link}>Create an event</Link>
        </p>
      ) : (
        <form onSubmit={submit} noValidate className={STYLES.card}>
          <SelectField
            label="Event" name="eventId" value={values.eventId} error={errors.eventId} placeholder="Choose an event"
            options={events.map((event) => ({ value: event._id, label: `${event.title} · ${formatDhaka(event.eventDate, { dateStyle: 'medium' })}` }))}
            onChange={(e) => chooseEvent(e.target.value)}
          />
          <SelectField
            label="Package (optional)" name="packageId" value={values.packageId}
            options={[{ value: '', label: 'No package: ask for a custom price' }, ...packages.map((p) => ({ value: p._id, label: `${p.name} · ${packagePriceLabel(p)}` }))]}
            onChange={(e) => change('packageId', e.target.value)}
          />
          <div className={STYLES.row}>
            <FormField label="Date" name="date" type="date" min={todayInDhaka()} value={values.date} error={errors.date} onChange={(e) => change('date', e.target.value)} />
            <SelectField label="Shift" name="shift" value={values.shift} error={errors.shift} options={SHIFT_OPTIONS} onChange={(e) => change('shift', e.target.value)} />
            <FormField label="Guests" name="guestCount" type="number" min="1" step="1" value={values.guestCount} error={errors.guestCount} onChange={(e) => change('guestCount', e.target.value)} />
          </div>
          <div>
            <label htmlFor="notes" className={STYLES.label}>Notes for the vendor (optional)</label>
            <textarea id="notes" rows={3} maxLength={MAX_NOTE} value={values.notes} onChange={(e) => change('notes', e.target.value)} className={STYLES.textarea} />
            {errors.notes && <p className={STYLES.fieldError}>{errors.notes}</p>}
          </div>
          {saveError && <p role="alert" className={STYLES.error}>{saveError}</p>}
          <button type="submit" disabled={saving} className={STYLES.submit}>{saving ? 'Sending…' : 'Request quotation'}</button>
        </form>
      )}
    </main>
  )
}
