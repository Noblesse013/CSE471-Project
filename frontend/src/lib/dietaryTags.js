import { useEffect, useState } from 'react'
import { api } from './api.js'

// The shared diet list (vegetarian, halal, gluten_free, …) is read from the backend (GET /api/dietary-tags)
// instead of being copied here, so the pages always match backend/utils/dietaryTags.js (#11).
// Each item is { tag: 'gluten_free', label: 'Gluten-free', allergy: true }. Loaded once per page load.

export const MAX_CUSTOM_TAGS = 10
export const MAX_CUSTOM_TAG_LENGTH = 40

let request = null
function loadDietaryTags() {
  if (!request) {
    request = api('/api/dietary-tags').then(({ data }) => data)
    request.catch(() => { request = null }) // try again next time
  }
  return request
}

// { tags: the list (null while loading), error }
export function useDietaryTags() {
  const [state, setState] = useState({ tags: null, error: null })
  useEffect(() => {
    let active = true
    loadDietaryTags().then(
      (tags) => active && setState({ tags, error: null }),
      (error) => active && setState({ tags: null, error }),
    )
    return () => { active = false }
  }, [])
  return state
}

// "No  Shellfish " -> "no shellfish", the way the backend stores custom needs.
export function normalizeCustomTag(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

// Is this text one of the shared diets ("Halal", "gluten free", "Gluten-free")? Returns its key, or null.
export function matchSharedTag(text, tags) {
  if (!tags) return null
  const typed = text.trim().toLowerCase()
  const key = typed.replace(/[\s-]+/g, '_')
  const found = tags.find((t) => t.tag === key || t.label.toLowerCase() === typed)
  return found ? found.tag : null
}

// Keys in the shared list's order, e.g. ['halal', 'vegan'] -> ['vegan', 'halal'], so saved and on-screen order match.
export function inListOrder(keys, tags) {
  if (!tags) return keys
  const chosen = new Set(keys)
  return tags.filter((t) => chosen.has(t.tag)).map((t) => t.tag)
}

export function labelFor(tag, tags) {
  const found = tags && tags.find((t) => t.tag === tag)
  return found ? found.label : tag
}
