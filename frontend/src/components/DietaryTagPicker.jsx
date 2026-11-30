import { useId, useState } from 'react'
import {
  MAX_CUSTOM_TAG_LENGTH, MAX_CUSTOM_TAGS, inListOrder, matchSharedTag, normalizeCustomTag,
} from '../lib/dietaryTags.js'

// Chips for the shared diets, plus (when onCustomChange is given) a box to add your own needs.
// `tags` is the list from useDietaryTags(); `selected` holds keys ('gluten_free'), `custom` holds text ('no shellfish').
// Typing a shared diet into the custom box ("Halal") selects its chip instead, so the two never mix.
export default function DietaryTagPicker({
  legend, hint, tags, loadError, selected, onSelectedChange, custom = [], onCustomChange, error, maxCustom = MAX_CUSTOM_TAGS,
}) {
  const id = useId()
  const [draft, setDraft] = useState('')
  const [draftMessage, setDraftMessage] = useState(null)

  const toggle = (tag) => {
    const next = selected.includes(tag) ? selected.filter((t) => t !== tag) : [...selected, tag]
    onSelectedChange(inListOrder(next, tags))
  }

  function addCustom() {
    const text = normalizeCustomTag(draft)
    if (!text) return
    const shared = matchSharedTag(text, tags)
    if (shared) {
      if (!selected.includes(shared)) onSelectedChange(inListOrder([...selected, shared], tags))
      setDraft('')
      setDraftMessage({ text: `“${draft.trim()}” is on the list, so it was selected above.` })
      return
    }
    if (text.length < 2 || text.length > MAX_CUSTOM_TAG_LENGTH) {
      setDraftMessage({ text: `Write 2 to ${MAX_CUSTOM_TAG_LENGTH} characters.`, error: true })
      return
    }
    if (custom.includes(text)) {
      setDraftMessage({ text: 'Already added.', error: true })
      return
    }
    if (custom.length >= maxCustom) {
      setDraftMessage({ text: `You can add up to ${maxCustom} of your own.`, error: true })
      return
    }
    onCustomChange([...custom, text])
    setDraft('')
    setDraftMessage(null)
  }

  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined

  return (
    <fieldset aria-describedby={describedBy}>
      <legend className="text-sm font-medium text-gray-800">{legend}</legend>
      {hint && <p id={`${id}-hint`} className="text-xs text-gray-500">{hint}</p>}

      {loadError && <p className="mt-2 text-sm text-red-600">Couldn’t load the diet list: {loadError.message}</p>}
      {!tags && !loadError && <p className="mt-2 text-sm text-gray-500">Loading diets…</p>}

      {tags && (
        <div className="mt-2 flex flex-wrap gap-2">
          {tags.map((t) => {
            const on = selected.includes(t.tag)
            return (
              <button
                key={t.tag}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(t.tag)}
                className={`rounded-full border px-3 py-1 text-sm transition ${
                  on
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : t.allergy
                      ? 'border-amber-400 bg-white text-gray-800 hover:bg-amber-50'
                      : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
                }`}
              >
                {on && <span aria-hidden="true">✓ </span>}
                {t.label}
                {t.allergy && <span className={`ml-1 text-xs ${on ? 'text-emerald-100' : 'text-amber-700'}`}>(allergy)</span>}
              </button>
            )
          })}
        </div>
      )}

      {onCustomChange && (
        <div className="mt-3">
          {custom.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-2" aria-label="Your own needs">
              {custom.map((need) => (
                <li key={need} className="flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 py-1 pl-3 pr-1 text-sm text-sky-900">
                  {need}
                  <button
                    type="button"
                    onClick={() => onCustomChange(custom.filter((c) => c !== need))}
                    aria-label={`Remove ${need}`}
                    className="rounded-full px-1.5 text-sky-700 hover:bg-sky-100"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <input
              aria-label="Add your own need"
              value={draft}
              maxLength={MAX_CUSTOM_TAG_LENGTH + 10}
              onChange={(e) => { setDraft(e.target.value); setDraftMessage(null) }}
              // Enter adds the need instead of submitting the whole form.
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom() } }}
              placeholder="Add your own, e.g. no shellfish"
              className="block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-gray-100"
            />
            <button
              type="button"
              onClick={addCustom}
              className="rounded-md border border-gray-300 px-3 text-sm text-gray-700 hover:bg-gray-50"
            >
              Add
            </button>
          </div>
          {draftMessage && (
            <p role={draftMessage.error ? 'alert' : 'status'} className={`mt-1 text-sm ${draftMessage.error ? 'text-red-600' : 'text-gray-600'}`}>
              {draftMessage.text}
            </p>
          )}
        </div>
      )}

      {error && <p id={`${id}-error`} className="mt-1 text-sm text-red-600">{error}</p>}
    </fieldset>
  )
}
