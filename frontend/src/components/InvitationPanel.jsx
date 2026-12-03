import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api.js'
import { INVITATION_TEMPLATES, formatDhaka } from '../lib/events.js'
import ConfirmDialog from './ConfirmDialog.jsx'

const TEMPLATE_LABELS = Object.fromEntries(INVITATION_TEMPLATES.map((t) => [t.value, t.label]))

const RSVP_STATUS_TEXT = {
  open: 'Guests can reply now.',
  closed: 'The reply deadline has passed.',
  not_open: 'Guests can open the link, but can only reply after you publish the event.',
}

// The invitation on the event page (#12): its design and deadline, and the link to share,
// with Copy, WhatsApp and "make a new link" (old links stop working).
export default function InvitationPanel({ event, sharePath, locked, onLinkChanged }) {
  const [copied, setCopied] = useState(false)
  const [confirmingNewLink, setConfirmingNewLink] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const invitation = event.invitation
  const url = sharePath ? `${window.location.origin}${sharePath}` : null

  async function copy() {
    setError('')
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('Copying didn’t work here. Select the link and copy it yourself.')
    }
  }

  async function makeNewLink() {
    setBusy(true)
    setError('')
    try {
      const { data, message } = await api(`/api/events/${event._id}/invitation/regenerate`, { method: 'POST' })
      setConfirmingNewLink(false)
      onLinkChanged(data.sharePath, message)
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  const whatsapp = url && `https://wa.me/?text=${encodeURIComponent(`You're invited to ${event.title}! Please reply here: ${url}`)}`

  return (
    <section className="mt-8" aria-labelledby="invitation-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="invitation-heading" className="text-lg font-semibold text-gray-900">Invitation</h2>
        {!locked && (
          <Link to={`/events/${event._id}/invitation`} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50">
            {invitation ? 'Edit invitation' : 'Create invitation'}
          </Link>
        )}
      </div>

      {!invitation ? (
        <p className="mt-2 text-sm text-gray-600">
          No invitation yet. Create one to get a link for your guests. You need it before you can publish.
        </p>
      ) : (
        <div className="mt-3 space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm text-gray-700">
            <strong>{TEMPLATE_LABELS[invitation.template] || invitation.template}</strong> design · Replies until{' '}
            <strong>{formatDhaka(invitation.rsvpDeadline, { dateStyle: 'medium', timeStyle: 'short' })}</strong>
          </p>
          <p className="text-sm text-gray-600">{RSVP_STATUS_TEXT[event.rsvpSummary.rsvpStatus] || ''}</p>

          {url && (
            <>
              <div className="flex flex-wrap gap-2">
                <label htmlFor="share-link" className="sr-only">Invitation link</label>
                <input
                  id="share-link" readOnly value={url} onFocus={(e) => e.target.select()}
                  className="min-w-0 flex-1 rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-800"
                />
                <button type="button" onClick={copy} className="rounded-md bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800">
                  {copied ? 'Copied ✓' : 'Copy link'}
                </button>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 hover:underline">Share on WhatsApp</a>
                <a href={sharePath} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:underline">Open as a guest</a>
                {!locked && (
                  <button type="button" onClick={() => { setError(''); setConfirmingNewLink(true) }} className="text-gray-600 hover:underline">
                    Make a new link
                  </button>
                )}
              </div>
            </>
          )}
          {error && !confirmingNewLink && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </div>
      )}

      <ConfirmDialog
        open={confirmingNewLink}
        title="Make a new invitation link?"
        confirmLabel="Make a new link"
        danger
        busy={busy}
        onConfirm={makeNewLink}
        onCancel={() => setConfirmingNewLink(false)}
      >
        <p>The link you already shared will <strong>stop working</strong>. Use this if the link reached people who weren&apos;t invited. Replies already received are kept.</p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </ConfirmDialog>
    </section>
  )
}
