import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AiSuggestionReview from './AiSuggestionReview.jsx'
import AiUsage from './AiUsage.jsx'
import InvitationCard from './InvitationCard.jsx'
import { api } from '../lib/api.js'
import { isPlanLimit, latestPending } from '../lib/ai.js'
import { INVITATION_TEMPLATES, findFont, findPalette, renderInvitationMessage } from '../lib/events.js'
import { UPGRADE_PATH } from '../lib/plans.js'

// Suggest a design (#74): AI picks a template, colour palette and font for the invitation from the
// app's own lists, to fit the event. The host sees the suggested design next to the current one,
// with the saved text, and applies or discards it (#69). Applying changes only the design.
// One click on Suggest is one AI request.
export default function AiInvitationDesign({ event, onApplied }) {
  const [suggestion, setSuggestion] = useState(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState(null)
  const [aiRuns, setAiRuns] = useState(0)
  const saved = Boolean(event.invitation)

  // A design the host hasn't decided on yet is shown again after a reload.
  useEffect(() => {
    let active = true
    api(`/api/ai/suggestions?event=${event._id}&status=pending`).then(
      ({ data }) => { if (active) setSuggestion(latestPending(data, 'template')) },
      () => {},
    )
    return () => { active = false }
  }, [event._id])

  async function ask() {
    setAsking(true)
    setError(null)
    try {
      const { data } = await api(`/api/events/${event._id}/ai/invitation-design`, { method: 'POST', body: {} })
      setSuggestion(data.suggestion)
    } catch (askError) {
      setError(askError)
    } finally {
      setAsking(false)
      setAiRuns((n) => n + 1)
    }
  }

  return (
    <section aria-labelledby="ai-design-heading" className="rounded-xl border border-violet-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="ai-design-heading" className="font-semibold text-gray-900">✨ Suggest a design with AI</h2>
          <p className="mt-1 text-sm text-gray-600">AI picks a template, colours and font from the app&rsquo;s designs to fit your event.</p>
        </div>
        {saved && (
          <button
            type="button" onClick={ask} disabled={asking}
            className="rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-60"
          >
            {asking ? 'Asking AI…' : suggestion ? 'Ask again' : 'Suggest a design'}
          </button>
        )}
      </div>
      {saved ? (
        <div className="mt-2"><AiUsage refreshKey={aiRuns} /></div>
      ) : (
        <p className="mt-3 rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-700">
          Save the invitation once (with its RSVP deadline), then AI can suggest a design for it.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error.message}
          {isPlanLimit(error) && <> <Link to={UPGRADE_PATH} className="font-medium underline">See plans</Link></>}
        </p>
      )}

      {suggestion && saved && (
        <AiSuggestionReview
          key={suggestion._id}
          suggestion={suggestion}
          onApplied={onApplied}
          preview={<DesignComparison event={event} suggestion={suggestion} />}
        />
      )}
    </section>
  )
}

const designName = ({ template, palette, font }) => [
  (INVITATION_TEMPLATES.find((t) => t.value === template) || { label: template }).label,
  findPalette(palette)?.label || 'template colours',
  findFont(font)?.label || "template's font",
].join(' · ')

// The current design and AI's, each drawn with the saved invitation text.
function DesignComparison({ event, suggestion }) {
  const message = renderInvitationMessage(event.invitation.message, {
    title: event.title, eventDate: event.eventDate, venue: event.venue, rsvpDeadline: event.invitation.rsvpDeadline,
  })
  const card = (design) => (
    <InvitationCard
      compact headingLevel={3}
      template={design.template} palette={design.palette} font={design.font}
      title={event.title} eventDate={event.eventDate} venue={event.venue} division={event.division}
      message={message} coverImage={event.invitation.coverImage}
    />
  )
  const now = { ...suggestion.before }
  const next = { ...suggestion.before, ...suggestion.changes }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <figure>
        <figcaption className="mb-1 text-xs text-gray-500">Now: {designName(now)}</figcaption>
        {card(now)}
      </figure>
      <figure>
        <figcaption className="mb-1 text-xs text-violet-700">AI suggests: {designName(next)}</figcaption>
        {card(next)}
      </figure>
    </div>
  )
}
