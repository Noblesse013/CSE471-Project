import { useState } from 'react'
import { api } from '../lib/api.js'
import { labelFor } from '../lib/dietaryTags.js'
import { MENU_CATEGORY_LABELS } from '../lib/events.js'
import DietaryTagPicker from './DietaryTagPicker.jsx'

// "4 coming, 2 maybe". Counted in people (each reply's party size).
function peopleText({ attending, maybe }) {
  if (!attending && !maybe) return 'No guest has asked for it yet'
  return [attending && `${attending} coming`, maybe && `${maybe} maybe`].filter(Boolean).join(', ')
}

function AllergyBadge() {
  return <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">Allergy</span>
}

// The dietary summary card (#11): people per diet from the RSVPs, which dishes suit each diet,
// and a warning for diets nobody has a dish for. `summary` is event.dietarySummary from the API.
export function DietarySummaryCard({ summary, hasMenu }) {
  const { tags, custom, uncovered } = summary
  const coming = tags.filter((t) => t.attending > 0)
  const uncoveredText = uncovered
    .map((tag) => tags.find((t) => t.tag === tag))
    .map((t) => (t.allergy ? `${t.label} (allergy)` : t.label))
    .join(', ')

  return (
    <section className="mt-8" aria-labelledby="diet-heading">
      <h2 id="diet-heading" className="text-lg font-semibold text-gray-900">Dietary needs</h2>

      {tags.length === 0 && custom.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">
          No dietary needs yet. Choose diets when you edit the event; guests’ needs appear here when they reply.
        </p>
      ) : (
        <>
          <p className="mt-2 text-gray-900">
            {coming.length ? coming.map((t) => `${t.label}: ${t.attending}`).join(' · ') : 'No guest who is coming has a dietary need yet.'}
          </p>

          <ul className="mt-3 divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {tags.map((t) => (
              <li key={t.tag} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div>
                  <span className="font-medium text-gray-900">{t.label}</span>
                  {t.allergy && <AllergyBadge />}
                  {t.requiredByHost && <span className="ml-2 text-xs text-gray-500">chosen by you</span>}
                  <p className="text-sm text-gray-600">{peopleText(t)}</p>
                </div>
                <p className={`text-sm ${t.covered ? 'text-emerald-700' : hasMenu ? 'text-red-700' : 'text-gray-500'}`}>
                  {t.covered ? `✓ ${t.servedBy.join(', ')}` : hasMenu ? '⚠ No dish yet' : 'No dish yet'}
                </p>
              </li>
            ))}
            {custom.map((c) => (
              <li key={c.need} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div>
                  <span className="font-medium text-gray-900">{c.need}</span>
                  <span className="ml-2 rounded bg-sky-50 px-1.5 py-0.5 text-xs text-sky-800">own need</span>
                  {c.requiredByHost && <span className="ml-2 text-xs text-gray-500">chosen by you</span>}
                  <p className="text-sm text-gray-600">{peopleText(c)}</p>
                </div>
                <p className="text-sm text-gray-500">Check the dishes yourself</p>
              </li>
            ))}
          </ul>

          {uncovered.length > 0 && (hasMenu ? (
            <p role="alert" className="mt-3 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
              No dish suits: {uncoveredText}. Tag a dish below, or add one.
            </p>
          ) : (
            <p className="mt-3 rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-700">
              Add the menu to check that every diet has a dish.
            </p>
          ))}
        </>
      )}
      <p className="mt-2 text-xs text-gray-500">
        Counted in people, including the guests each reply brings. “Maybe” is shown separately; “not coming” doesn’t count.
      </p>
    </section>
  )
}

// The diets each dish suits, which the host can change per dish (#11). Dishes, quantities and
// prices are edited in the "Menu and budget" section (MenuBudget.jsx, #10).
// Saving sends the whole menu with the event's version, so a change made in another tab isn't overwritten.
export function MenuDiets({ event, tags, locked, onSaved }) {
  const [editing, setEditing] = useState(null) // index of the dish being edited
  const [draft, setDraft] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function startEditing(index) {
    setEditing(index)
    setDraft(event.menu[index].dietaryTags)
    setError('')
  }

  async function save(index) {
    setSaving(true)
    setError('')
    const menu = event.menu.map((m, i) => ({
      name: m.name, category: m.category, portionPerGuest: m.portionPerGuest, unit: m.unit,
      unitPrice: m.unitPrice || 0,
      dietaryTags: i === index ? draft : m.dietaryTags,
    }))
    try {
      const { data } = await api(`/api/events/${event._id}`, { method: 'PATCH', body: { menu, version: event.__v } })
      setEditing(null)
      onSaved(data, `Diets saved for ${event.menu[index].name}.`)
    } catch (err) {
      setError(err.code === 'EVENT_CHANGED'
        ? 'This event was changed somewhere else. Reload the page and try again.'
        : err.message)
    }
    setSaving(false)
  }

  return (
    <section className="mt-8" aria-labelledby="menu-heading">
      <h2 id="menu-heading" className="text-lg font-semibold text-gray-900">Diets each dish suits</h2>
      {event.menu.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">Add dishes in “Menu and budget” above, then tag the diets each one suits.</p>
      ) : (
        <ul className="mt-3 divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {event.menu.map((dish, index) => (
            <li key={dish._id || dish.name} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-gray-900">{dish.name}</p>
                  <p className="text-sm text-gray-600">{MENU_CATEGORY_LABELS[dish.category] || dish.category}</p>
                </div>
                {!locked && editing !== index && (
                  <button
                    type="button"
                    onClick={() => startEditing(index)}
                    disabled={editing !== null}
                    className="rounded-md border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Edit diets
                  </button>
                )}
              </div>

              {editing === index ? (
                <fieldset disabled={saving} className="mt-3 space-y-3 rounded-lg bg-gray-50 p-3">
                  <DietaryTagPicker
                    legend={`Diets ${dish.name} suits`}
                    tags={tags}
                    selected={draft}
                    onSelectedChange={setDraft}
                  />
                  {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => save(index)}
                      className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      {saving ? 'Saving…' : 'Save diets'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-white"
                    >
                      Cancel
                    </button>
                  </div>
                </fieldset>
              ) : (
                <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`Diets ${dish.name} suits`}>
                  {dish.dietaryTags.length === 0 && <li className="text-sm text-gray-500">No diets tagged</li>}
                  {dish.dietaryTags.map((tag) => {
                    const allergy = tags && tags.find((t) => t.tag === tag && t.allergy)
                    return (
                      <li
                        key={tag}
                        className={`rounded-full px-2.5 py-0.5 text-xs ${allergy ? 'bg-amber-100 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}
                      >
                        {labelFor(tag, tags)}
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
