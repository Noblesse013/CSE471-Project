import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AiInvitationDesign from '../components/AiInvitationDesign.jsx'
import AiInvitationWording from '../components/AiInvitationWording.jsx'
import FormField from '../components/FormField.jsx'
import InvitationCard from '../components/InvitationCard.jsx'
import DesignGallery, { PreviewDialog } from '../components/invitation/DesignGallery.jsx'
import { designsFor, findDesign, occasionFor } from '../lib/invitationDesigns.js'
import { api } from '../lib/api.js'
import {
  INVITATION_FONTS, INVITATION_MESSAGE_MAX, INVITATION_MESSAGE_MIN, INVITATION_PALETTES, INVITATION_TEMPLATES, LOCKED_STATUSES, PLACEHOLDERS,
  fromDhakaInput, renderInvitationMessage, toDhakaInput, unknownPlaceholders,
} from '../lib/events.js'
import { fieldErrorFrom } from '../lib/fieldErrors.js'
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from '../lib/providers.js'
import { PageLoading } from '../components/Motion.jsx'

const FIELDS = ['template', 'palette', 'font', 'message', 'rsvpDeadline', 'coverImage']
const DEFAULT_MESSAGE = 'Dear {guest},\n\nYou are warmly invited to {title} on {date} at {venue}.\n\nPlease let us know if you can come by {deadline}.'

// The design a new invitation starts on: the first illustrated one for the kind of event, or the
// classic card when there is none for it.
function startingDesign(eventType) {
  const occasion = occasionFor(eventType)
  return occasion === 'all' ? 'classic' : designsFor(occasion)[0].value
}

// /events/:id/invitation: write the invitation (#12) with a live preview of what guests will see.
export default function InvitationEditorPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [event, setEvent] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [values, setValues] = useState(null)
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [now] = useState(() => new Date())
  const [watching, setWatching] = useState(false)
  const messageRef = useRef(null)

  useEffect(() => {
    let active = true
    api(`/api/events/${id}`).then(
      ({ data }) => {
        if (!active) return
        setEvent(data)
        const inv = data.invitation
        setValues({
          // A new invitation starts on the first design for the kind of event.
          template: inv ? inv.template : startingDesign(data.eventType),
          palette: (inv && inv.palette) || '',
          font: (inv && inv.font) || '',
          message: inv ? inv.message : DEFAULT_MESSAGE,
          rsvpDeadline: inv ? toDhakaInput(inv.rsvpDeadline) : '',
          coverImage: (inv && inv.coverImage) || '',
        })
      },
      (error) => active && setLoadError(error),
    )
    return () => { active = false }
  }, [id])

  const backLink = <Link to={`/events/${id}`} className="link text-sm">← Back to the event</Link>

  if (loadError) {
    return (
      <main className="page">
        <Link to="/dashboard/host" className="link text-sm">← My events</Link>
        <p role="alert" className="mt-4 text-gray-700">
          {loadError.code === 'EVENT_NOT_FOUND' || loadError.code === 'INVALID_ID' ? 'Event not found.' : loadError.message}
        </p>
      </main>
    )
  }
  if (!event || !values) return <PageLoading />
  if (LOCKED_STATUSES.includes(event.status)) {
    return (
      <main className="page">
        {backLink}
        <p className="mt-4 text-gray-700">This event is {event.status}, so its invitation can no longer be changed.</p>
      </main>
    )
  }

  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }
  // A collection design brings its own colours and font, so those choices are cleared.
  const pickTemplate = (template) => {
    set('template', template)
    if (findDesign(template)) setValues((current) => ({ ...current, palette: '', font: '' }))
  }
  const design = findDesign(values.template)
  const chosenLabel = (INVITATION_TEMPLATES.find((t) => t.value === values.template) || { label: values.template }).label

  // Puts {placeholder} where the cursor is in the message.
  function insertPlaceholder(key) {
    const box = messageRef.current
    const text = `{${key}}`
    const start = box ? box.selectionStart : values.message.length
    const end = box ? box.selectionEnd : values.message.length
    set('message', values.message.slice(0, start) + text + values.message.slice(end))
    requestAnimationFrame(() => {
      if (!box) return
      box.focus()
      box.setSelectionRange(start + text.length, start + text.length)
    })
  }

  // Uploads the chosen picture (shared upload helper, #16) and puts its link in the cover field.
  // It is only kept on the invitation when the host presses Save.
  async function uploadCover(e) {
    const file = e.target.files && e.target.files[0]
    e.target.value = '' // choosing the same file again still triggers a change
    if (!file) return
    if (!PHOTO_TYPES.includes(file.type)) return setErrors((c) => ({ ...c, coverImage: 'Choose a JPG, PNG or WebP picture.' }))
    if (file.size > MAX_PHOTO_BYTES) return setErrors((c) => ({ ...c, coverImage: 'The picture must be 2 MB or smaller.' }))
    setUploading(true)
    try {
      const form = new FormData()
      form.append('cover', file)
      const { data } = await api(`/api/events/${id}/invitation/cover`, { method: 'POST', body: form })
      set('coverImage', data.url)
    } catch (error) {
      setErrors((c) => ({ ...c, coverImage: error.message }))
    } finally {
      setUploading(false)
    }
  }

  function validate() {
    const found = {}
    const text = values.message.trim()
    if (text.length < INVITATION_MESSAGE_MIN || text.length > INVITATION_MESSAGE_MAX) {
      found.message = `The message must be ${INVITATION_MESSAGE_MIN} to ${INVITATION_MESSAGE_MAX} characters.`
    } else if (unknownPlaceholders(text).length) {
      found.message = `Unknown placeholder ${unknownPlaceholders(text).map((k) => `{${k}}`).join(', ')}. Use the buttons above the message.`
    }
    if (!values.rsvpDeadline) found.rsvpDeadline = 'Choose the last day guests can reply.'
    else {
      const deadline = new Date(fromDhakaInput(values.rsvpDeadline))
      if (deadline <= new Date()) found.rsvpDeadline = 'The deadline must be in the future.'
      else if (deadline >= new Date(event.eventDate)) found.rsvpDeadline = 'The deadline must be before the event starts.'
    }
    const cover = values.coverImage.trim()
    if (cover && (!/^https?:\/\/\S+$/i.test(cover) || cover.length > 2048)) found.coverImage = 'Paste a web address that starts with https://'
    return found
  }

  async function save(e) {
    e.preventDefault()
    const found = validate()
    setErrors(found)
    setMessage('')
    if (Object.keys(found).length) return
    setSaving(true)
    try {
      const body = {
        template: values.template,
        ...(values.palette ? { palette: values.palette } : {}),
        ...(values.font ? { font: values.font } : {}),
        message: values.message.trim(),
        rsvpDeadline: fromDhakaInput(values.rsvpDeadline),
        ...(values.coverImage.trim() ? { coverImage: values.coverImage.trim() } : {}),
      }
      await api(`/api/events/${id}/invitation`, { method: 'PUT', body })
      navigate(`/events/${id}`, {
        replace: true,
        state: { notice: event.status === 'draft' ? 'Invitation saved. Publish the event so guests can reply.' : 'Invitation saved.' },
      })
    } catch (error) {
      const fieldError = fieldErrorFrom(error, FIELDS)
      if (fieldError) setErrors(fieldError)
      else setMessage(error.message)
      setSaving(false)
    }
  }

  const unknown = unknownPlaceholders(values.message)
  const deadlineIso = values.rsvpDeadline ? fromDhakaInput(values.rsvpDeadline) : null
  const previewMessage = renderInvitationMessage(values.message, {
    title: event.title, eventDate: event.eventDate, venue: event.venue, rsvpDeadline: deadlineIso,
  })

  return (
    <main className="page">
      {backLink}
      <h1 className="page-title mt-2">{event.invitation ? 'Edit the invitation' : 'Create the invitation'}</h1>
      <p className="mt-1 text-sm text-gray-600">Guests open it from a link you share. They can reply without an account until the deadline.</p>

      <div className="mt-6">
        <DesignGallery value={values.template} onChange={pickTemplate} event={event} message={previewMessage} />
      </div>

      <h2 className="section-title mt-10">2. Write your invitation</h2>
      <div className="mt-4 grid gap-8 lg:grid-cols-2">
        <form onSubmit={save} noValidate className="card p-6">
          <fieldset disabled={saving} className="space-y-5">
            {message && <p role="alert" className="alert alert-error">{message}</p>}

            <p className="rounded-[10px] border-2 border-ink bg-butter/60 px-3 py-2 text-sm text-ink">
              Design: <strong>{chosenLabel}</strong>{' '}
              <a href="#gallery-heading" className="link">change</a>
            </p>

            {design ? (
              <p className="text-sm text-gray-700">
                This design has its own colours and lettering. To pick your own, choose one of the <strong>Simple</strong> designs.
              </p>
            ) : (<>
            <fieldset>
              <legend className="text-sm font-medium text-gray-800">Colours</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {[{ value: '', label: 'Template colours' }, ...INVITATION_PALETTES].map((p) => (
                  <label
                    key={p.value || 'template'}
                    title={p.label}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-300 ${
                      values.palette === p.value ? 'border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600' : 'border-gray-300 hover:border-gray-400'
                    }`}
                  >
                    <input type="radio" name="palette" value={p.value} className="sr-only" checked={values.palette === p.value} onChange={() => set('palette', p.value)} />
                    {p.background && (
                      <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-bold" style={{ background: p.background, color: p.heading, borderColor: p.accent }}>
                        A
                      </span>
                    )}
                    <span className="text-gray-800">{p.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="font" className="block text-sm font-medium text-gray-800">Font</label>
              <select
                id="font" value={values.font} onChange={(e) => set('font', e.target.value)}
                className="input mt-1"
              >
                <option value="">The template's own font</option>
                {INVITATION_FONTS.map((f) => <option key={f.value} value={f.value} style={{ fontFamily: f.family }}>{f.label}</option>)}
              </select>
              {errors.palette && <p className="mt-1 text-sm text-red-600">{errors.palette}</p>}
              {errors.font && <p className="mt-1 text-sm text-red-600">{errors.font}</p>}
            </div>
            </>)}

            <div>
              <label htmlFor="message" className="block text-sm font-medium text-gray-800">Message</label>
              <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Insert into the message">
                {PLACEHOLDERS.map((p) => (
                  <button
                    key={p.key} type="button" onClick={() => insertPlaceholder(p.key)}
                    className="rounded-full border border-gray-300 px-2.5 py-0.5 text-xs text-gray-700 hover:bg-gray-50"
                    title={`Insert {${p.key}}`}
                  >
                    + {p.label}
                  </button>
                ))}
              </div>
              <textarea
                id="message" ref={messageRef} rows={8} maxLength={INVITATION_MESSAGE_MAX}
                value={values.message} onChange={(e) => set('message', e.target.value)}
                aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? 'message-error' : 'message-hint'}
                className={`mt-2 block w-full rounded-md border px-3 py-2 text-gray-900 shadow-sm focus:outline-none focus:ring-2 disabled:bg-gray-100 ${
                  errors.message ? 'border-red-500 focus:ring-red-200' : 'border-gray-300 focus:border-emerald-600 focus:ring-emerald-100'
                }`}
              />
              {errors.message ? (
                <p id="message-error" className="mt-1 text-sm text-red-600">{errors.message}</p>
              ) : (
                <p id="message-hint" className="mt-1 text-xs text-gray-500">
                  {unknown.length
                    ? <span className="text-red-600">Unknown placeholder {unknown.map((k) => `{${k}}`).join(', ')}.</span>
                    : 'Words in {curly brackets} are filled in for each guest.'}
                  {' '}{values.message.length}/{INVITATION_MESSAGE_MAX}
                </p>
              )}
            </div>

            <FormField
              label="RSVP deadline (Dhaka time)" name="rsvpDeadline" type="datetime-local"
              value={values.rsvpDeadline} onChange={(e) => set('rsvpDeadline', e.target.value)} error={errors.rsvpDeadline}
              min={toDhakaInput(now)} max={toDhakaInput(new Date(new Date(event.eventDate).getTime() - 60000))}
              hint={`Must be before the event starts. Guests can change their answer until then.`}
            />

            <FormField
              label="Cover picture (optional)" name="coverImage" type="url" placeholder="https://…"
              value={values.coverImage} onChange={(e) => set('coverImage', e.target.value)} error={errors.coverImage}
              hint="Upload a picture (JPG, PNG or WebP, up to 2 MB) or paste a link that starts with https://"
            />
            <div className="-mt-3 flex flex-wrap items-center gap-3">
              <input type="file" id="cover-input" accept={PHOTO_TYPES.join(',')} onChange={uploadCover} className="sr-only" disabled={uploading} />
              <label
                htmlFor="cover-input"
                className={`btn btn-secondary btn-sm has-[:focus-visible]:ring-2 ${uploading ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
              >
                {uploading ? 'Uploading…' : 'Upload a picture'}
              </label>
              {values.coverImage && !uploading && (
                <button type="button" onClick={() => set('coverImage', '')} className="text-sm text-red-700 hover:underline">
                  Remove cover
                </button>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => navigate(`/events/${id}`)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={uploading} className="btn btn-primary">
                {saving ? 'Saving…' : 'Save invitation'}
              </button>
            </div>
          </fieldset>
        </form>

        <section aria-labelledby="preview-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="preview-heading" className="text-sm font-medium text-gray-500">Preview: what guests will see</h2>
            {design && <button type="button" onClick={() => setWatching(true)} className="btn btn-secondary btn-sm">▶ Watch the opening</button>}
          </div>
          {watching && design && (
            <PreviewDialog
              design={design}
              card={{ title: event.title, eventDate: event.eventDate, venue: event.venue, division: event.division }}
              message={previewMessage}
              onClose={() => setWatching(false)}
            />
          )}
          <div className="mt-2 lg:sticky lg:top-24">
            <InvitationCard
              template={values.template}
              title={event.title}
              eventDate={event.eventDate}
              venue={event.venue}
              division={event.division}
              message={previewMessage}
              coverImage={/^https?:\/\/\S+$/i.test(values.coverImage.trim()) ? values.coverImage.trim() : null}
              palette={values.palette || null}
              font={values.font || null}
            />
          </div>
          <p className="mt-2 text-xs text-gray-500">
            {'{guest}'} shows as &ldquo;Guest&rdquo; on the shared page, because the same link goes to everyone.
          </p>

          <div className="mt-6">
            <AiInvitationWording
              event={event}
              onApplied={(updated) => {
                // Applying saved AI's text on the invitation; show it in the editor too.
                setEvent(updated)
                if (updated.invitation) set('message', updated.invitation.message)
              }}
            />
          </div>

          <div className="mt-6">
            <AiInvitationDesign
              event={event}
              onApplied={(updated) => {
                // Applying saved AI's design on the invitation; show it in the editor too.
                setEvent(updated)
                if (updated.invitation) {
                  setValues((current) => ({
                    ...current,
                    template: updated.invitation.template,
                    palette: updated.invitation.palette || '',
                    font: updated.invitation.font || '',
                  }))
                }
              }}
            />
          </div>
        </section>
      </div>
    </main>
  )
}
