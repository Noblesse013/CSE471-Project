import { useState } from 'react'
import { api } from '../lib/api.js'
import { INVITATION_TEMPLATES, findFont, findPalette, formatTaka } from '../lib/events.js'

// The one review box for every AI suggestion (#69): what the event has now next to what AI
// suggests, with Apply and Discard. Nothing changes until the host clicks Apply.
//
//   <AiSuggestionReview
//     suggestion={suggestion}                        // from the AI feature's response
//     onApplied={(event, message) => { setEvent(event); setNotice(message) }}
//     onDiscarded={(message) => setNotice(message)}
//     preview={<DesignComparison … />}               // optional: shown instead of the field-by-field view
//   />
//
// Applying uses the same rules as the edit form, so it can still be refused (e.g. the event
// changed since: "Ask AI again"). The error shows in the box and the suggestion stays open.

const FIELD_LABELS = {
  budget: 'Budget',
  menu: 'Menu',
  message: 'Invitation message',
  template: 'Invitation template',
  palette: 'Colours',
  font: 'Font',
}

const KIND_TITLES = {
  budget: 'AI suggests a budget',
  food_plan: 'AI suggests a food plan',
  wording: 'AI suggests invitation wording',
  template: 'AI suggests an invitation design',
}

function MenuList({ menu }) {
  if (!menu || menu.length === 0) return <p className="text-gray-500">No dishes</p>
  return (
    <ul className="space-y-1">
      {menu.map((item) => (
        <li key={item.name}>
          <span className="font-medium">{item.name}</span>{' '}
          <span className="text-gray-600">
            {item.portionPerGuest} {item.unit.replace('_', ' ')} per guest
            {item.unitPrice ? ` · ${formatTaka(item.unitPrice)} per ${item.unit.replace('_', ' ')}` : ''}
          </span>
        </li>
      ))}
    </ul>
  )
}

const amount = (quantity, unit) => `${quantity} ${String(unit).replace('_', ' ')}`

// A food plan (#72): each dish's planned amount now next to AI's, why, and any dish AI adds for a diet.
function FoodPlanChanges({ plan }) {
  return (
    <div className="space-y-3 text-sm">
      <p className="text-gray-700">For <strong>{plan.headcount}</strong> {plan.headcount === 1 ? 'person' : 'people'}.</p>
      <div className="overflow-x-auto rounded-md border border-gray-200 bg-white">
        <table className="w-full min-w-[30rem] text-left">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-600">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Dish</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Now</th>
              <th scope="col" className="px-3 py-2 text-right font-medium text-violet-700">AI suggests</th>
              <th scope="col" className="px-3 py-2 font-medium">Why</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {plan.items.map((item) => (
              <tr key={item.dish}>
                <td className="px-3 py-2 font-medium text-gray-900">{item.dish}</td>
                <td className="px-3 py-2 text-right text-gray-600">{amount(item.nowPlanned, item.unit)}</td>
                <td className="px-3 py-2 text-right font-medium text-gray-900">{amount(item.quantity, item.unit)}</td>
                <td className="px-3 py-2 text-gray-600">{item.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {plan.newDishes.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-600">Dishes AI adds for a diet</h4>
          <ul className="mt-1 space-y-1">
            {plan.newDishes.map((dish) => (
              <li key={dish.name}>
                <span className="font-medium">{dish.name}</span>{' '}
                <span className="text-gray-600">
                  {amount(dish.quantity, dish.unit)} · {dish.dietaryTags.join(', ')}
                  {dish.unitPrice ? ` · ${formatTaka(dish.unitPrice)} per ${String(dish.unit).replace('_', ' ')}` : ''}
                  {dish.reason ? ` · ${dish.reason}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Value({ field, value }) {
  if (value === null || value === undefined) {
    return <p className="text-gray-500">{field === 'palette' || field === 'font' ? "The template's own" : 'Not set'}</p>
  }
  if (field === 'budget') return <p className="font-medium">{formatTaka(value)}</p>
  if (field === 'menu') return <MenuList menu={value} />
  if (field === 'template') {
    const template = INVITATION_TEMPLATES.find((t) => t.value === value)
    return <p><span className="font-medium">{template ? template.label : value}</span>{template && <span className="text-gray-600">: {template.description}</span>}</p>
  }
  if (field === 'palette') return <p className="font-medium">{findPalette(value)?.label || value}</p>
  if (field === 'font') return <p className="font-medium">{findFont(value)?.label || value}</p>
  return <p className="whitespace-pre-line">{String(value)}</p>
}

export default function AiSuggestionReview({ suggestion, onApplied, onDiscarded, preview = null }) {
  const [busy, setBusy] = useState(null) // 'apply' | 'discard' | null
  const [error, setError] = useState('')
  const [status, setStatus] = useState(suggestion.status)
  // false when applying changed nothing because the event already had AI's values.
  const [changed, setChanged] = useState(true)

  async function decide(action) {
    setBusy(action)
    setError('')
    try {
      const { data, message } = await api(`/api/ai/suggestions/${suggestion._id}/${action}`, { method: 'POST' })
      if (action === 'apply') {
        setStatus('applied')
        setChanged(data.changed !== false)
        if (onApplied) onApplied(data.event, message)
      } else {
        setStatus('discarded')
        if (onDiscarded) onDiscarded(message)
      }
    } catch (decideError) {
      // Already decided in another tab: show it as decided instead of an error.
      if (decideError.code === 'SUGGESTION_APPLIED') setStatus('applied')
      else if (decideError.code === 'SUGGESTION_DISCARDED') setStatus('discarded')
      else setError(decideError.message)
    } finally {
      setBusy(null)
    }
  }

  const fields = Object.keys(suggestion.changes)
  const open = status === 'pending'
  return (
    <section aria-label={KIND_TITLES[suggestion.kind] || 'AI suggestion'} className="mt-4 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
      <h3 className="font-semibold text-gray-900">✨ {KIND_TITLES[suggestion.kind] || 'AI suggestion'}</h3>
      {suggestion.note && <p className="mt-1 text-sm text-gray-700">{suggestion.note}</p>}

      {preview ? (
        <div className="mt-3">{preview}</div>
      ) : suggestion.kind === 'food_plan' && suggestion.output && Array.isArray(suggestion.output.items) ? (
        <div className="mt-3"><FoodPlanChanges plan={suggestion.output} /></div>
      ) : (
      <div className="mt-3 space-y-3">
        {fields.map((field) => (
          <div key={field}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-600">{FIELD_LABELS[field] || field}</h4>
            <div className="mt-1 grid gap-2 text-sm sm:grid-cols-2">
              <div className="rounded-md border border-gray-200 bg-white p-3">
                <p className="mb-1 text-xs text-gray-500">Now</p>
                <Value field={field} value={suggestion.before[field]} />
              </div>
              <div className="rounded-md border border-violet-300 bg-white p-3">
                <p className="mb-1 text-xs text-violet-700">AI suggests</p>
                <Value field={field} value={suggestion.changes[field]} />
              </div>
            </div>
          </div>
        ))}
      </div>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}

      {open ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => decide('apply')}
            disabled={busy !== null}
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy === 'apply' ? 'Applying…' : 'Apply'}
          </button>
          <button
            type="button"
            onClick={() => decide('discard')}
            disabled={busy !== null}
            className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-50"
          >
            {busy === 'discard' ? 'Discarding…' : 'Discard'}
          </button>
          <span className="text-xs text-gray-500">Nothing changes until you apply it.</span>
        </div>
      ) : (
        <p className="mt-4 text-sm text-gray-600">
          {status === 'discarded'
            ? 'Discarded. Nothing was changed.'
            : changed ? '✓ Applied to your event.' : 'Your event already matched this suggestion, so nothing changed.'}
        </p>
      )}
    </section>
  )
}
