// Food outcomes (#99): what happened to food after it was delivered, in words for the screen.
// The numbers come from GET /api/pickups/:id/outcome; the rule that keeps them balanced lives on
// the backend (backend/utils/foodOutcome.js).

// The parts, in the order people meet them, with the words shown on screen.
export const OUTCOME_PART_LABELS = {
  accepted: 'Accepted',
  distributed: 'Handed out',
  shortage: "Didn't arrive",
  disputed: 'Disputed',
  rejectedUnsafe: 'Rejected as unsafe',
  disposed: 'Thrown away',
  redirected: 'Sent elsewhere',
}

// The amounts to show: what was delivered, each part that has something in it, and what is still
// to record. [] when there is no outcome yet.
export function outcomeRows(outcome) {
  if (!outcome || !outcome.recorded) return []
  const rows = [{ key: 'delivered', label: 'Delivered', quantity: outcome.delivered }]
  for (const [part, label] of Object.entries(OUTCOME_PART_LABELS)) {
    const quantity = outcome.parts ? outcome.parts[part] : 0
    if (quantity > 0) rows.push({ key: part, label, quantity })
  }
  rows.push({ key: 'remaining', label: 'Still to record', quantity: outcome.remaining })
  return rows
}

// What has happened so far, worded for who received the food: { tone, title, text } or null.
// `amount` turns a number into words with the unit, e.g. (n) => formatQuantity(n, 'kg').
export function outcomeHeadline(outcome, amount = String) {
  if (!outcome || !outcome.recorded) return null
  const receiver = (outcome.coordinator && outcome.coordinator.name) || 'The receiving coordinator'
  if (outcome.status === 'complete') {
    return { tone: 'green', title: 'All recorded', text: `Every part of the ${amount(outcome.delivered)} is accounted for.` }
  }
  if (outcome.status === 'in_progress') {
    return { tone: 'amber', title: 'Partly recorded', text: `${amount(outcome.remaining)} still to record.` }
  }
  if (outcome.category === 'orphanage') {
    return { tone: 'amber', title: 'Not confirmed yet', text: `${receiver} hasn't recorded how much arrived and was accepted.` }
  }
  if (outcome.category === 'street') {
    return { tone: 'amber', title: 'No distribution recorded yet', text: `${receiver} hasn't recorded how much was handed out.` }
  }
  return { tone: 'amber', title: 'Not recorded yet', text: 'Nothing has been recorded since the delivery.' }
}
