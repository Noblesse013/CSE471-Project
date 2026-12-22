import { useCallback, useEffect, useState } from 'react'
import { NoteBox } from './ContextCard.jsx'
import {
  ListPanel, PanelEmpty, PanelError, PanelNote, PRIMARY_BUTTON, SECONDARY_BUTTON, Row, RowActions, RowList,
} from './Dashboard.jsx'
import FormField from './FormField.jsx'
import { api } from '../lib/api.js'
import { addedNotice, newLinkNotice, setupLinkFrom, setupLinkNote } from '../lib/collectors.js'

// Must match backend/models/Collector.js.
const VEHICLES = [
  { value: 'on_foot', label: 'On foot' },
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'motorbike', label: 'Motorbike' },
  { value: 'car', label: 'Car' },
  { value: 'van', label: 'Van' },
]
const AVAILABILITY = [
  { value: 'available', label: 'Available' },
  { value: 'busy', label: 'Busy' },
  { value: 'off_duty', label: 'Off duty' },
]
const VEHICLE_LABELS = Object.fromEntries(VEHICLES.map((item) => [item.value, item.label]))
const AVAILABILITY_LABELS = Object.fromEntries(AVAILABILITY.map((item) => [item.value, item.label]))

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMPTY = { name: '', phone: '', email: '', serviceArea: '', vehicleType: 'motorbike', availability: 'available' }
const COLUMNS = 'md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7rem_8rem_11rem]'

function validate(form, isNew) {
  const errors = {}
  const name = form.name.trim()
  if (name.length < 2 || name.length > 80) errors.name = 'Full name must be 2 to 80 characters.'
  if (!form.phone.trim()) errors.phone = 'Enter a phone number.'
  else if (form.phone.trim().length > 20) errors.phone = 'Use at most 20 characters.'
  if (isNew && !EMAIL.test(form.email.trim())) errors.email = 'Enter a valid email address.'
  if (form.serviceArea.trim().length > 80) errors.serviceArea = 'Use at most 80 characters.'
  return errors
}

function SelectField({ label, name, value, onChange, options }) {
  return (
    <label htmlFor={name} className="block text-sm font-medium text-gray-800">
      {label}
      <select
        id={name}
        name={name}
        value={value}
        onChange={onChange}
        className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900 shadow-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100"
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  )
}

// The coordinator's own collectors. A collector cannot sign up: the coordinator adds them
// here, and the one-time setup link is emailed to the collector. The link is shown too, so
// the coordinator can copy and send it if the email didn't go out.
export default function MyCollectors() {
  const [collectors, setCollectors] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // The one-time link just made: { path, emailed, name, email }, shown once.
  const [link, setLink] = useState(null)
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState(null)

  const load = useCallback(() => api('/api/collectors/mine').then(
    ({ data }) => { setCollectors(data); setError('') },
    (loadError) => setError(loadError.message),
  ), [])

  useEffect(() => { load() }, [load])

  const isNew = form && form.mode === 'new'
  const setupUrl = link ? `${window.location.origin}${link.path}` : ''
  const linkNote = setupLinkNote(link)

  // Opens the add or edit form with these values, clearing old messages.
  function openForm(values) {
    setForm(values)
    setErrors({})
    setFormError('')
    setNotice('')
    setLink(null)
  }

  const startAdd = () => openForm({ mode: 'new', ...EMPTY })

  function startEdit(collector) {
    openForm({
      mode: 'edit',
      id: collector._id,
      name: collector.name,
      phone: collector.phone,
      email: collector.email,
      serviceArea: collector.serviceArea || '',
      vehicleType: collector.vehicleType,
      availability: collector.availability,
    })
  }

  const update = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }

  async function submit(event) {
    event.preventDefault()
    const found = validate(form, isNew)
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length) return

    setSaving(true)
    try {
      const body = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        serviceArea: form.serviceArea.trim(),
        vehicleType: form.vehicleType,
        availability: form.availability,
      }
      if (isNew) body.email = form.email.trim()
      const result = isNew
        ? await api('/api/collectors', { method: 'POST', body })
        : await api(`/api/collectors/${form.id}`, { method: 'PATCH', body })
      if (isNew) {
        const added = setupLinkFrom(result.data, result.data && result.data.collector)
        setLink(added)
        setNotice(addedNotice(added))
      } else {
        setLink(null)
        setNotice(result.message || 'Saved.')
      }
      setForm(null)
      setErrors({})
      await load()
    } catch (saveError) {
      if (saveError.code === 'EMAIL_TAKEN') setErrors({ email: saveError.message })
      else setFormError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(collector) {
    if (collector.isActive && !window.confirm(`Deactivate ${collector.name}? They will not be able to log in or be assigned.`)) return
    setBusyId(collector._id)
    setError('')
    setNotice('')
    setLink(null)
    try {
      const result = collector.isActive
        ? await api(`/api/collectors/${collector._id}/deactivate`, { method: 'POST' })
        : await api(`/api/collectors/${collector._id}`, { method: 'PATCH', body: { isActive: true } })
      setNotice(result.message)
      await load()
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusyId(null)
    }
  }

  async function createNewLink(collector) {
    setBusyId(collector._id)
    setError('')
    setNotice('')
    setLink(null)
    try {
      const result = await api(`/api/collectors/${collector._id}/setup-link`, { method: 'POST' })
      const replaced = setupLinkFrom(result.data, collector)
      setLink(replaced)
      setNotice(newLinkNotice(replaced))
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusyId(null)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(setupUrl)
      setNotice('Setup link copied.')
    } catch {
      setNotice('Copy the link above and send it to the collector.')
    }
  }

  return (
    <ListPanel
      title="My collectors"
      shown={collectors ? collectors.length : null}
      controls={!form && <button type="button" onClick={startAdd} className={PRIMARY_BUTTON}>Add collector</button>}
    >
      {error && <PanelError what="your collectors" error={{ message: error }} onRetry={load} />}
      {notice && <div className="px-5 pt-4"><NoteBox tone="green">{notice}</NoteBox></div>}

      {link && (
        <div className={`mx-5 mt-4 rounded-lg border p-4 ${
          linkNote.tone === 'green' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
        >
          <p className="text-sm font-semibold">One-time setup link</p>
          <p className="mt-1 text-sm">{linkNote.text}</p>
          <p className="mt-1 text-sm">It works once and expires in 7 days. It is the only time the link is shown.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              readOnly
              value={setupUrl}
              onFocus={(event) => event.target.select()}
              aria-label="Collector setup link"
              className="min-w-0 flex-1 rounded-md border border-emerald-300 bg-white px-3 py-2 text-sm text-gray-900"
            />
            <button type="button" onClick={copyLink} className={SECONDARY_BUTTON}>Copy</button>
          </div>
        </div>
      )}

      {form && (
        <form onSubmit={submit} noValidate className="border-b border-gray-200 bg-gray-50 px-5 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-gray-900">{isNew ? 'Add a collector' : `Edit ${form.name}`}</h3>
            <button type="button" onClick={() => setForm(null)} className="text-sm font-medium text-gray-600 hover:underline">Cancel</button>
          </div>
          <p className="mt-1 text-sm text-gray-600">
            Collectors cannot sign up. Add their details and we&apos;ll email them a one-time link to set their password.
          </p>
          {formError && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <FormField label="Full name" name="name" autoComplete="name" value={form.name} onChange={update} error={errors.name} />
            <FormField label="Phone" name="phone" type="tel" autoComplete="tel" value={form.phone} onChange={update} error={errors.phone} />
            {isNew ? (
              <FormField label="Email" name="email" type="email" autoComplete="email" value={form.email} onChange={update} error={errors.email} hint="The setup link will be emailed to this address. They use it to log in." />
            ) : (
              <FormField label="Email" name="email" type="email" value={form.email} readOnly disabled hint="The login email cannot be changed here." />
            )}
            <FormField label="Service area" name="serviceArea" value={form.serviceArea} onChange={update} error={errors.serviceArea} hint="Optional: the area they usually cover." />
            <SelectField label="Vehicle" name="vehicleType" value={form.vehicleType} onChange={update} options={VEHICLES} />
            <SelectField label="Availability" name="availability" value={form.availability} onChange={update} options={AVAILABILITY} />
          </div>
          <button
            type="submit"
            disabled={saving}
            className={`mt-4 ${PRIMARY_BUTTON} disabled:cursor-not-allowed disabled:opacity-60`}
          >
            {saving ? 'Saving...' : isNew ? 'Add collector' : 'Save changes'}
          </button>
        </form>
      )}

      {!collectors && !error && <PanelNote>Loading...</PanelNote>}
      {collectors && collectors.length === 0 && (
        <PanelEmpty title="No collectors yet">
          Add the person who picks up food for you. They will get a one-time link to set their password.
        </PanelEmpty>
      )}

      {collectors && collectors.length > 0 && (
        <RowList columns={COLUMNS} headings={['Collector', 'Service area', 'Vehicle', 'Status', 'Actions']}>
          {collectors.map((collector) => (
            <Row key={collector._id} columns={COLUMNS}>
              <span className="min-w-0">
                <span className="block font-semibold text-gray-900">{collector.name}</span>
                <span className="block truncate text-gray-600">{collector.phone}</span>
                <span className="block truncate text-xs text-gray-500">{collector.email}</span>
              </span>
              <span className="text-gray-700">{collector.serviceArea || 'Not set'}</span>
              <span className="text-gray-700">{VEHICLE_LABELS[collector.vehicleType] || collector.vehicleType}</span>
              <span>
                <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                  collector.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'
                }`}
                >
                  {collector.isActive ? 'Active' : 'Deactivated'}
                </span>
                <span className="mt-1 block text-xs text-gray-500">{AVAILABILITY_LABELS[collector.availability] || collector.availability}</span>
              </span>
              <RowActions>
                <button type="button" onClick={() => startEdit(collector)} className="text-left font-medium text-emerald-700 hover:underline">Edit</button>
                <button
                  type="button"
                  onClick={() => toggleActive(collector)}
                  disabled={busyId === collector._id}
                  className="text-left font-medium text-gray-700 hover:underline disabled:opacity-50"
                >
                  {collector.isActive ? 'Deactivate' : 'Reactivate'}
                </button>
                {collector.isActive && (
                  <button
                    type="button"
                    onClick={() => createNewLink(collector)}
                    disabled={busyId === collector._id}
                    className="text-left font-medium text-emerald-700 hover:underline disabled:opacity-50"
                  >
                    New setup link
                  </button>
                )}
              </RowActions>
            </Row>
          ))}
        </RowList>
      )}
    </ListPanel>
  )
}
