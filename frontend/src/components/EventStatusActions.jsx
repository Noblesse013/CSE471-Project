import { useState } from 'react'
import { api } from '../lib/api.js'
import { celebrate } from '../lib/confetti.js'
import { formatDhaka } from '../lib/events.js'
import { useNow } from '../lib/useNow.js'
import ConfirmDialog from './ConfirmDialog.jsx'

// Publish (draft -> published) and Mark completed (published -> completed) buttons for the event page.
// The server checks the same rules (PATCH /api/events/:id/status): publishing needs an invitation with a
// deadline still ahead, and an event can only be completed once its start time has passed.
export default function EventStatusActions({ event, onChanged }) {
  const now = useNow()
  const [action, setAction] = useState(null) // 'published' | 'completed' while its dialog is open
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (event.status !== 'draft' && event.status !== 'published') return null

  const started = new Date(event.eventDate).getTime() <= now
  const canPublish = event.status === 'draft' && Boolean(event.invitation)
  const canComplete = event.status === 'published' && started

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      const { data, message } = await api(`/api/events/${event._id}/status`, { method: 'PATCH', body: { status: action } })
      setAction(null)
      if (action === 'published') celebrate()
      onChanged(data, message)
    } catch (err) {
      setError(err.code === 'STATUS_CHANGED' ? 'The status was changed somewhere else. Reload the page.' : err.message)
    }
    setBusy(false)
  }

  const open = (next) => { setError(''); setAction(next) }

  return (
    <>
      {event.status === 'draft' && (
        <button
          type="button" onClick={() => open('published')} disabled={!canPublish}
          title={canPublish ? undefined : 'Create the invitation first'}
          className="btn btn-primary"
        >
          Publish
        </button>
      )}
      {event.status === 'draft' && !canPublish && <span className="order-last basis-full text-xs text-gray-500 sm:order-none sm:basis-auto">Create the invitation to publish</span>}
      {event.status === 'published' && (
        <button
          type="button" onClick={() => open('completed')} disabled={!canComplete}
          title={canComplete ? undefined : `Available once the event starts (${formatDhaka(event.eventDate, { dateStyle: 'medium', timeStyle: 'short' })})`}
          className="btn btn-primary"
        >
          Mark completed
        </button>
      )}
      {event.status === 'published' && !canComplete && (
        <span className="order-last basis-full text-xs text-gray-500 sm:order-none sm:basis-auto">You can mark it completed once it starts</span>
      )}

      <ConfirmDialog
        open={action !== null}
        title={action === 'published' ? 'Publish this event?' : 'Mark this event as completed?'}
        confirmLabel={action === 'published' ? 'Publish' : 'Mark completed'}
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setAction(null)}
      >
        {action === 'published' ? (
          <p>
            Guests with the invitation link can reply until{' '}
            <strong>{event.invitation && formatDhaka(event.invitation.rsvpDeadline)}</strong>.
            You can still edit the event and the invitation afterwards.
          </p>
        ) : (
          <p>
            The event, menu and invitation can&apos;t be changed after this. You can then share any leftover food
            with people who need it.
          </p>
        )}
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </ConfirmDialog>
    </>
  )
}
