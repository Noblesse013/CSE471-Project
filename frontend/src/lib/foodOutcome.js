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
  if (outcome.category === 'orphanage' && outcome.actions && outcome.actions.confirm) {
    return { tone: 'amber', title: 'Not confirmed yet', text: 'Record how much arrived and how much you accepted.' }
  }
  if (outcome.category === 'orphanage') {
    return { tone: 'amber', title: 'Not confirmed yet', text: `${receiver} hasn't recorded how much arrived and was accepted.` }
  }
  if (outcome.category === 'street') {
    return { tone: 'amber', title: 'No distribution recorded yet', text: `${receiver} hasn't recorded how much was handed out.` }
  }
  return { tone: 'amber', title: 'Not recorded yet', text: 'Nothing has been recorded since the delivery.' }
}

// Why part of a delivery can be disputed (the Assignment 03 list the backend checks against).
export const DISPUTE_REASON_LABELS = {
  quantity_mismatch: 'The amount was wrong',
  quality_issue: 'Quality problem',
  spoiled: 'Spoiled',
  wrong_item: 'Wrong food',
  damaged_packaging: 'Damaged packaging',
  late_delivery: 'Arrived too late',
  other: 'Something else',
}

// The amounts in "Confirm what arrived", with the words the form uses.
const ARRIVAL_FIELDS = [
  ['received', 'How much arrived'],
  ['accepted', 'Accepted'],
  ['rejectedUnsafe', 'Rejected as unsafe'],
  ['disputed', 'Disputed'],
]

const round = (value) => Math.round(value * 1e6) / 1e6
const textOf = (value) => (typeof value === 'string' ? value.trim() : '')

// A typed amount as a number: blank is 0 (null for "How much arrived", which is required), and
// anything that isn't a number of 0 or more is NaN.
function amountOf(form, field) {
  const value = form[field]
  if (value === '' || value === null || value === undefined) return field === 'received' ? null : 0
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : NaN
}

// The form as numbers, and what they leave: `shortage` (didn't arrive) and `undecided` (arrived,
// but not accepted, rejected or disputed). Both are null while the amounts don't add up.
export function arrivalAmounts(form, delivered) {
  const amounts = Object.fromEntries(ARRIVAL_FIELDS.map(([field]) => [field, amountOf(form, field)]))
  const valid = Object.values(amounts).every((value) => typeof value === 'number' && !Number.isNaN(value))
  const decided = valid ? round(amounts.accepted + amounts.rejectedUnsafe + amounts.disputed) : null
  const fits = valid && amounts.received <= delivered && decided <= amounts.received
  return {
    ...amounts,
    shortage: fits ? round(delivered - amounts.received) : null,
    undecided: fits ? round(amounts.received - decided) : null,
  }
}

// Why the form can't be saved yet ('' when it can), checked like the backend does.
// `decimals`: whether the unit takes decimals (kg, litre…); `amount` writes a number with its unit.
export function arrivalProblem(form, { delivered, decimals, amount = String }) {
  for (const [field, label] of ARRIVAL_FIELDS) {
    const value = amountOf(form, field)
    if (value === null) return 'Enter how much arrived.'
    if (Number.isNaN(value)) return `${label} must be a number of 0 or more.`
    if (!decimals && !Number.isInteger(value)) return `${label} must be a whole number.`
  }
  const { received, accepted, rejectedUnsafe, disputed } = arrivalAmounts(form, delivered)
  if (received > delivered) return `How much arrived can't be more than the ${amount(delivered)} delivered.`
  const decided = round(accepted + rejectedUnsafe + disputed)
  if (decided > received) {
    return `Accepted, rejected and disputed add up to ${amount(decided)}, which is more than the ${amount(received)} that arrived.`
  }
  if (rejectedUnsafe > 0 && !textOf(form.safetyReason)) return 'Say why the food was rejected as unsafe.'
  if (disputed > 0 && !DISPUTE_REASON_LABELS[form.disputeReason]) return 'Choose a reason for the dispute.'
  if (disputed > 0 && !textOf(form.disputeDetails)) return 'Describe what is disputed.'
  return ''
}

// What the amounts record, in one sentence: "Accepted 15 kg, 3 kg disputed, 2 kg not decided yet."
// '' while the amounts don't add up.
export function arrivalSummary(amounts, amount = String) {
  if (amounts.shortage === null || amounts.undecided === null) return ''
  const pieces = [`accepted ${amount(amounts.accepted)}`]
  if (amounts.rejectedUnsafe > 0) pieces.push(`${amount(amounts.rejectedUnsafe)} rejected as unsafe`)
  if (amounts.disputed > 0) pieces.push(`${amount(amounts.disputed)} disputed`)
  if (amounts.undecided > 0) pieces.push(`${amount(amounts.undecided)} not decided yet`)
  if (amounts.shortage > 0) pieces.push(`${amount(amounts.shortage)} didn't arrive`)
  const sentence = pieces.join(', ')
  return `${sentence[0].toUpperCase()}${sentence.slice(1)}.`
}

// The body for POST /api/pickups/:id/outcome/confirm. A reason is sent only with its amount.
export function arrivalBody(form) {
  const body = Object.fromEntries(ARRIVAL_FIELDS.map(([field]) => [field, amountOf(form, field)]))
  if (body.rejectedUnsafe > 0) body.safetyReason = textOf(form.safetyReason)
  if (body.disputed > 0) {
    body.disputeReason = form.disputeReason
    body.disputeDetails = textOf(form.disputeDetails)
  }
  if (textOf(form.note)) body.note = textOf(form.note)
  return body
}

// What the orphanage said when it confirmed, as label and text rows ([] before it confirms).
export function confirmationDetails(outcome, amount = String) {
  const confirmation = outcome && outcome.confirmation
  if (!confirmation) return []
  const rows = [{ key: 'received', label: 'Arrived', text: amount(confirmation.received) }]
  if (confirmation.safetyReason) rows.push({ key: 'safety', label: 'Why it was unsafe', text: confirmation.safetyReason })
  if (confirmation.disputeReason) {
    const reason = DISPUTE_REASON_LABELS[confirmation.disputeReason] || confirmation.disputeReason
    rows.push({ key: 'dispute', label: 'Dispute', text: confirmation.disputeDetails ? `${reason}: ${confirmation.disputeDetails}` : reason })
  }
  if (confirmation.note) rows.push({ key: 'note', label: 'Note', text: confirmation.note })
  return rows
}
