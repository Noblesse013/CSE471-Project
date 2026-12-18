// AI help for hosts (#88), shared by the AI panels. The server checks every AI answer and decides
// everything; these are only labels and small helpers for showing what it sends.

// Budget option categories (#71). The same keys as the expense categories (backend models/Expense.js).
export const BUDGET_CATEGORY_LABELS = {
  food: 'Food',
  venue: 'Venue',
  decoration: 'Decoration',
  transport: 'Transport',
  entertainment: 'Entertainment',
  other: 'Other',
}

// Invitation wording (#73). Must match backend utils/aiWording.js (TONES, LANGUAGES).
export const WORDING_TONES = [
  { value: 'formal', label: 'Formal', description: 'Polite and respectful, like a printed card' },
  { value: 'friendly', label: 'Friendly', description: 'Warm and personal, like a note to friends' },
  { value: 'festive', label: 'Festive', description: 'Joyful and celebratory' },
]
export const WORDING_LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'bn', label: 'Bangla (বাংলা)' },
]

// The newest batch of pending suggestions of one kind (e.g. the last budget comparison), in the
// order AI gave them. `list` is GET /api/ai/suggestions?event=…&status=pending (newest first).
export function latestBatch(list, kind) {
  const newest = list.find((s) => s.kind === kind && s.batch)
  if (!newest) return []
  return list.filter((s) => s.batch === newest.batch).reverse()
}

// The newest pending suggestion of one kind (e.g. the last food plan the host hasn't decided on), or
// null. `list` is GET /api/ai/suggestions?event=…&status=pending (newest first).
export function latestPending(list, kind) {
  return list.find((s) => s.kind === kind && s.status === 'pending') || null
}

// Errors from the AI buttons that need more than their message: the plan's limit (show an upgrade
// link) and an answer AI couldn't give (try again).
export const isPlanLimit = (error) => Boolean(error && error.code === 'PLAN_LIMIT_REACHED')
