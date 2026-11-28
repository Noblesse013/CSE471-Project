// Finds which form field a backend error is about, so the message can be shown next to that field.
//
// Validation messages start with or mention the field, e.g. "guestCount must be a whole number."
// or "Every item in organizers must be text…". Some 409 conflicts are about one field too.
// Returns { field: message }, or null if the error isn't about a single field.

const CONFLICT_FIELDS = {
  GUEST_COUNT_TOO_LOW: 'guestCount',
  DEADLINE_AFTER_EVENT: 'eventDate',
  ORGANIZER_HAS_EXPENSES: 'organizers',
}

export function fieldErrorFrom(error, fields) {
  if (!error) return null
  const conflictField = CONFLICT_FIELDS[error.code]
  if (conflictField && fields.includes(conflictField)) return { [conflictField]: error.message }
  if (error.code !== 'VALIDATION_ERROR' || typeof error.message !== 'string') return null

  let best = null
  for (const field of fields) {
    const at = error.message.search(new RegExp(`\\b${field}\\b`))
    if (at !== -1 && (best === null || at < best.at)) best = { field, at }
  }
  return best ? { [best.field]: error.message } : null
}
