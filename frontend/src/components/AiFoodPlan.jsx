import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AiSuggestionReview from './AiSuggestionReview.jsx'
import AiUsage from './AiUsage.jsx'
import { api } from '../lib/api.js'
import { isPlanLimit, latestPending } from '../lib/ai.js'
import { UPGRADE_PATH } from '../lib/plans.js'

// Improve the food plan with AI (#72): AI suggests how much of each dish to make for the people who
// are coming, keeping their diets in mind, and may add a dish when no dish suits a diet. The host
// sees each dish's amount now next to AI's in the review box (#69) and applies or discards it.
// Applying uses the same rules as editing the menu by hand. One click is one AI request.
export default function AiFoodPlan({ event, onApplied }) {
  const [suggestion, setSuggestion] = useState(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState(null)
  const [aiRuns, setAiRuns] = useState(0)

  // A plan the host hasn't decided on yet is shown again after a reload.
  useEffect(() => {
    let active = true
    api(`/api/ai/suggestions?event=${event._id}&status=pending`).then(
      ({ data }) => { if (active) setSuggestion(latestPending(data, 'food_plan')) },
      () => {},
    )
    return () => { active = false }
  }, [event._id])

  async function ask() {
    setAsking(true)
    setError(null)
    try {
      const { data } = await api(`/api/events/${event._id}/ai/food-plan`, { method: 'POST', body: {} })
      setSuggestion(data.suggestion)
    } catch (askError) {
      setError(askError)
    } finally {
      setAsking(false)
      setAiRuns((n) => n + 1)
    }
  }

  const noMenu = event.menu.length === 0
  return (
    <section className="mt-8" aria-labelledby="ai-food-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="ai-food-heading" className="text-lg font-semibold text-gray-900">Improve the food plan with AI</h2>
          <p className="text-sm text-gray-600">
            AI suggests how much of each dish to make for the people coming and checks every diet is covered.
            Nothing changes until you apply it.
          </p>
        </div>
        <button
          type="button" onClick={ask} disabled={asking || noMenu}
          className="rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-60"
        >
          {asking ? 'Asking AI…' : suggestion ? 'Ask again' : '✨ Improve food plan'}
        </button>
      </div>
      <div className="mt-1"><AiUsage refreshKey={aiRuns} /></div>
      {noMenu && <p className="mt-2 text-sm text-gray-600">Add dishes to the menu first.</p>}

      {error && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error.message}
          {isPlanLimit(error) && <> <Link to={UPGRADE_PATH} className="font-medium underline">See plans</Link></>}
        </p>
      )}

      {suggestion && (
        <AiSuggestionReview
          key={suggestion._id}
          suggestion={suggestion}
          onApplied={onApplied}
        />
      )}
    </section>
  )
}
