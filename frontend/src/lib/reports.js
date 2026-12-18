// Event reports (#100): small helpers for showing what GET /api/events/:id/report sends. The server
// builds every number; these only format them.

// [{ unit, quantity }] -> "15 kg · 30 plates", or "None" when there is nothing.
export function quantitiesText(list) {
  if (!Array.isArray(list) || list.length === 0) return 'None'
  return list.map(({ quantity, unit }) => `${quantity} ${String(unit).replace('_', ' ')}`).join(' · ')
}

export const CONTRIBUTOR_TYPE_LABELS = {
  guest: 'Guest',
  family: 'Family',
  friend: 'Friend',
  sponsor: 'Sponsor',
  organization: 'Organization',
}

export const ACCEPTANCE_LABELS = {
  pending: 'Awaiting confirmation',
  accepted: 'Accepted',
  disputed: 'Disputed',
}

export const OUTCOME_LABELS = {
  orphanage: 'Orphanage',
  street: 'Street distribution',
  unclassified: 'Destination type unknown',
}
