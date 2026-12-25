import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../lib/api.js'
import { celebrate } from '../lib/confetti.js'
import { useDietaryTags } from '../lib/dietaryTags.js'
import DietaryTagPicker from '../components/DietaryTagPicker.jsx'
import InvitationCard from '../components/InvitationCard.jsx'
import { PageLoading } from '../components/Motion.jsx'
import { formatDhaka } from '../lib/events.js'
import { useNow } from '../lib/useNow.js'

export default function InvitationPage() {
  const { token } = useParams()
  const [invitation, setInvitation] = useState(null)
  const [error, setError] = useState(null)
  const [guestName, setGuestName] = useState('')
  const [contact, setContact] = useState('')
  const [response, setResponse] = useState('yes')
  const [partySize, setPartySize] = useState('1')
  const [dietary, setDietary] = useState([])
  const [custom, setCustom] = useState([])
  const [sent, setSent] = useState(false)
  const [saving, setSaving] = useState(false)
  const diets = useDietaryTags()
  const now = useNow()

  useEffect(() => {
    let active = true
    api(`/api/invitations/${token}`).then(
      ({ data }) => active && setInvitation(data),
      (error) => active && setError(error),
    )
    return () => { active = false }
  }, [token])

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await api(`/api/invitations/${token}/rsvp`, {
        method: 'POST',
        body: { guestName, contact, response, partySize: Number(partySize), dietaryNeeds: dietary, customDietaryNeeds: custom },
      })
      setSent(true)
      if (response === 'yes') celebrate()
    } catch (error) {
      setError(error)
    } finally {
      setSaving(false)
    }
  }

  if (error && !invitation) {
    return <main className="page-form"><h1 className="text-xl font-semibold">Invitation not found</h1></main>
  }
  if (!invitation) return <PageLoading width="page-form" />

  return (
    <main className="page-form">
      {/* The same card as the host's preview, in the chosen design (#12). */}
      <InvitationCard
        template={invitation.template}
        title={invitation.title}
        eventDate={invitation.eventDate}
        venue={invitation.venue}
        division={invitation.division}
        message={invitation.message}
        coverImage={invitation.coverImage}
        palette={invitation.palette}
        font={invitation.font}
      />

      {invitation.status !== 'published' ? (
        <p className="mt-6 rounded-md bg-gray-100 px-4 py-3 text-gray-700">
          {invitation.status === 'cancelled' ? 'This event was cancelled.'
            : invitation.status === 'completed' ? 'This event has already taken place.'
            : 'This invitation is not open for RSVPs yet.'}
        </p>
      ) : new Date(invitation.rsvpDeadline).getTime() <= now && !sent ? (
        // The server refuses late replies too; this just says so before the guest fills in the form.
        <p className="mt-6 rounded-md bg-gray-100 px-4 py-3 text-gray-700">
          Replies closed on {formatDhaka(invitation.rsvpDeadline)}. Please contact the host directly.
        </p>
      ) : sent ? (
        <p role="status" className="mt-6 rounded-md bg-emerald-50 px-4 py-3 text-emerald-800">
          Thank you! You can change your answer until {formatDhaka(invitation.rsvpDeadline)}.
        </p>
      ) : (
        <form onSubmit={submit} className="card mt-6 space-y-4 p-6">
          <h2 className="text-lg font-semibold">Reply</h2>
          <p className="text-sm text-gray-600">
            Please reply by <strong>{formatDhaka(invitation.rsvpDeadline)}</strong>. Already replied? Send it again with the
            same email or phone number to change your answer.
          </p>
          <label className="block text-sm font-medium">Name<input required value={guestName} onChange={(e) => setGuestName(e.target.value)} className="input mt-1" /></label>
          <label className="block text-sm font-medium">Email or phone<input required value={contact} onChange={(e) => setContact(e.target.value)} className="input mt-1" /></label>
          <label className="block text-sm font-medium">Response<select value={response} onChange={(e) => setResponse(e.target.value)} className="input mt-1"><option value="yes">Yes</option><option value="maybe">Maybe</option><option value="no">No</option></select></label>
          <label className="block text-sm font-medium">People (including you)<input type="number" min="1" max="10" value={partySize} onChange={(e) => setPartySize(e.target.value)} className="input mt-1" /></label>
          <DietaryTagPicker legend="Dietary needs" tags={diets.tags} loadError={diets.error} selected={dietary} onSelectedChange={setDietary} custom={custom} onCustomChange={setCustom} />
          {error && <p role="alert" className="text-sm text-red-700">{error.message}</p>}
          <button disabled={saving} className="btn btn-primary">{saving ? 'Sending…' : 'Send RSVP'}</button>
        </form>
      )}
    </main>
  )
}
