import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AiSuggestionReview from './AiSuggestionReview.jsx'
import AiUsage from './AiUsage.jsx'
import { api } from '../lib/api.js'
import { WORDING_LANGUAGES, WORDING_TONES, isPlanLimit, latestPending } from '../lib/ai.js'
import { UPGRADE_PATH } from '../lib/plans.js'

// Suggest wording (#73): AI writes or improves the invitation text in the tone the host picks
// (formal, friendly, festive), in English or Bangla. The date, time and venue stay the event's own:
// AI writes {date} and {venue}, filled in for guests. The host reviews it (#69) and applies or
// discards it. Applying saves the new message on the invitation; one click on Suggest is one AI request.
//
// AI starts from the saved invitation, so the invitation must have been saved once.
export default function AiInvitationWording({ event, onApplied }) {
  const [tone, setTone] = useState('friendly')
  const [language, setLanguage] = useState('en')
  const [suggestion, setSuggestion] = useState(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState(null)
  const [aiRuns, setAiRuns] = useState(0)
  const saved = Boolean(event.invitation)

  // Wording the host hasn't decided on yet is shown again after a reload.
  useEffect(() => {
    let active = true
    api(`/api/ai/suggestions?event=${event._id}&status=pending`).then(
      ({ data }) => { if (active) setSuggestion(latestPending(data, 'wording')) },
      () => {},
    )
    return () => { active = false }
  }, [event._id])

  async function ask() {
    setAsking(true)
    setError(null)
    try {
      const { data } = await api(`/api/events/${event._id}/ai/invitation-wording`, { method: 'POST', body: { tone, language } })
      setSuggestion(data.suggestion)
    } catch (askError) {
      setError(askError)
    } finally {
      setAsking(false)
      setAiRuns((n) => n + 1)
    }
  }

  return (
    <section aria-labelledby="ai-wording-heading" className="rounded-xl border border-violet-200 bg-white p-5 shadow-sm">
      <h2 id="ai-wording-heading" className="font-semibold text-gray-900">✨ Suggest wording with AI</h2>
      <p className="mt-1 text-sm text-gray-600">
        AI rewrites your saved message in the tone you choose. The date, time and venue always come from your event.
      </p>

      {saved ? (
        <>
          <fieldset className="mt-3" disabled={asking}>
            <legend className="text-sm font-medium text-gray-800">Tone</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {WORDING_TONES.map((t) => (
                <label
                  key={t.value}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-violet-300 ${
                    tone === t.value ? 'border-violet-600 bg-violet-50 text-violet-900' : 'border-gray-300 text-gray-700 hover:border-gray-400'
                  }`}
                  title={t.description}
                >
                  <input type="radio" name="ai-tone" value={t.value} className="sr-only" checked={tone === t.value} onChange={() => setTone(t.value)} />
                  {t.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium text-gray-800">
              Language
              <select
                value={language} onChange={(e) => setLanguage(e.target.value)} disabled={asking}
                className="mt-1 block rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900"
              >
                {WORDING_LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </label>
            <button
              type="button" onClick={ask} disabled={asking}
              className="rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-60"
            >
              {asking ? 'Asking AI…' : suggestion ? 'Ask again' : 'Suggest wording'}
            </button>
          </div>
          <div className="mt-2"><AiUsage refreshKey={aiRuns} /></div>
        </>
      ) : (
        <p className="mt-3 rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-700">
          Save the invitation once (with its RSVP deadline), then AI can suggest wording for it.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error.message}
          {isPlanLimit(error) && <> <Link to={UPGRADE_PATH} className="font-medium underline">See plans</Link></>}
        </p>
      )}

      {suggestion && (
        <AiSuggestionReview key={suggestion._id} suggestion={suggestion} onApplied={onApplied} />
      )}
    </section>
  )
}
