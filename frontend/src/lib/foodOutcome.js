// Food outcomes: what happened to food after it was delivered, in words for the screen.
// The numbers come from GET /api/pickups/:id/outcome. The balance rule lives on the backend
// (backend/utils/foodOutcome.js); the checks here only repeat it so the form can explain early.
//
// Each form has three helpers:  xxxProblem(form) -> '' or a message
//                               xxxBody(form)    -> what is sent to the API
//                               xxxSummary(...)  -> the sentence shown under the form (some forms)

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

// Which food this is and where it went, for the outcome's own page (opened from History), e.g.
// 'Chicken biryani · from Dana Donor to Hope Orphanage'. '' when there is no outcome yet.
export function outcomeFoodLine(outcome) {
  if (!outcome) return ''
  const from = outcome.donor && outcome.donor.name ? ` · from ${outcome.donor.name}` : ''
  const to = outcome.coordinator && outcome.coordinator.name
    ? `${from ? ' to' : ' · to'} ${outcome.coordinator.name}`
    : ''
  return `${outcome.foodName || 'Food'}${from}${to}`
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
  const actions = outcome.actions || {}
  if (outcome.category === 'orphanage') {
    const text = actions.confirm
      ? 'Record how much arrived and how much you accepted.'
      : `${receiver} hasn't recorded how much arrived and was accepted.`
    return { tone: 'amber', title: 'Not confirmed yet', text }
  }
  if (outcome.category === 'street') {
    const text = actions.distribute
      ? 'Record each time you hand out this food: how much, to about how many people, and where.'
      : `${receiver} hasn't recorded how much was handed out.`
    return { tone: 'amber', title: 'No distribution recorded yet', text }
  }
  return { tone: 'amber', title: 'Not recorded yet', text: 'Nothing has been recorded since the delivery.' }
}

// Why part of a delivery can be disputed (the same list the backend checks).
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
const blank = (value) => value === undefined || value === null || String(value).trim() === ''

// The amount check shared by distribution, disposal, shortage and destination change.
//   label: e.g. 'How much was thrown away'   tooMuch: the message when it is more than `remaining`
// Returns '' when the amount is fine.
function amountProblem(value, label, { remaining, decimals, tooMuch }) {
  if (blank(value)) return `Enter ${label.charAt(0).toLowerCase()}${label.slice(1)}.`
  const quantity = Number(value)
  if (!Number.isFinite(quantity) || quantity <= 0) return `${label} must be a number more than 0.`
  if (!decimals && !Number.isInteger(quantity)) return `${label} must be a whole number.`
  if (round(quantity) > remaining) return tooMuch
  return ''
}

// ---------- 1. Confirm what arrived (orphanage) ----------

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

// ---------- 2. Record a distribution (street group) ----------
// Totals only, one entry each time food is handed out.

const HOUR_MS = 60 * 60 * 1000
const MAX_PEOPLE = 10000
// A phone number (9 or more digits, maybe split by spaces or dashes) or an email address.
const CONTACT_DETAILS = /(?:\d[\s-]?){9,}|\S+@\S+\.\S+/

// The Dhaka day of a moment, "YYYY-MM-DD" (Bangladesh is UTC+6 all year), like the backend.
export const dhakaDay = (date) => new Date(new Date(date).getTime() + 6 * HOUR_MS).toISOString().slice(0, 10)

// "2026-12-12" -> "12 Dec 2026"
export const dayLabel = (day) => new Date(`${day}T00:00:00+06:00`)
  .toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric' })

// "about 40 people", "about 1 person"
export const peopleText = (count) => `about ${count} ${count === 1 ? 'person' : 'people'}`

// Why "Record distribution" can't be saved yet ('' when it can), checked like the backend does.
// `remaining` is what is left to record; `decimals` says whether the unit takes decimals;
// `deliveredOn` and `today` are the first and last day allowed; `amount` writes a number with its unit.
export function distributionProblem(form, { remaining, decimals, deliveredOn, today, amount = String }) {
  const tooMuch = `Only ${amount(remaining)} is left to record.`
  const problem = amountProblem(form.quantity, 'How much you handed out', { remaining, decimals, tooMuch })
  if (problem) return problem
  if (blank(form.peopleServed)) return 'Enter about how many people you gave food to.'
  const people = Number(form.peopleServed)
  if (!Number.isInteger(people) || people < 1 || people > MAX_PEOPLE) {
    return 'About how many people must be a whole number from 1 to 10,000.'
  }
  const area = textOf(form.area)
  if (!area) return 'Enter the area where you handed it out.'
  if (area.length > 100) return 'Keep the area to 100 characters.'
  if (CONTACT_DETAILS.test(area)) return 'Leave phone numbers and email addresses out of the area: only totals are recorded.'
  if (!form.distributedOn) return 'Choose the day you handed it out.'
  if (form.distributedOn > today) return 'The date can\'t be in the future.'
  if (form.distributedOn < deliveredOn) return `The date can't be before the food was delivered on ${dayLabel(deliveredOn)}.`
  return ''
}

// The body for POST /api/pickups/:id/outcome/distributions: the four totals and nothing else.
export function distributionBody(form) {
  return {
    quantity: Number(form.quantity),
    peopleServed: Number(form.peopleServed),
    area: textOf(form.area),
    distributedOn: form.distributedOn,
  }
}

// The running total the form shows: this entry, then the totals once it is saved, e.g.
// { entry: '8 kg to about 40 people in Kamalapur station.',
//   total: 'In total: 15 of 20 kg handed out, to about 70 people.', left: '5 kg left to record.' }
// null until the amount and the people add up.
export function distributionSummary(form, outcome, amount = String) {
  const quantity = Number(form.quantity)
  const people = Number(form.peopleServed)
  if (!(quantity > 0) || round(quantity) > outcome.remaining || !Number.isInteger(people) || people < 1) return null
  const area = textOf(form.area)
  const handedOut = round(((outcome.parts && outcome.parts.distributed) || 0) + quantity)
  const left = round(outcome.remaining - quantity)
  const share = handedOut === outcome.delivered ? `all ${amount(outcome.delivered)}` : `${handedOut} of ${amount(outcome.delivered)}`
  return {
    entry: `${amount(round(quantity))} to ${peopleText(people)}${area ? ` in ${area}` : ''}.`,
    total: `In total: ${share} handed out, to ${peopleText((outcome.peopleServed || 0) + people)}.`,
    left: left > 0 ? `${amount(left)} left to record.` : 'Nothing left to record.',
  }
}

// What the outreach group handed out, as rows for the card (oldest day first, as the API sends them).
export function distributionRows(outcome, amount = String) {
  return ((outcome && outcome.distributions) || []).map((entry) => ({
    key: entry._id,
    day: dayLabel(entry.distributedOn),
    area: entry.area,
    amount: amount(entry.quantity),
    people: peopleText(entry.peopleServed),
  }))
}

// ---------- 3. Lost food: disposal and shortage ----------

// Why part of a delivery was thrown away (the list the backend checks against).
export const DISPOSAL_REASON_LABELS = {
  spoiled: 'Spoiled',
  unsafe: 'Unsafe to eat',
  expired: 'Past its date',
  other: 'Something else',
}

// `options`: { remaining, decimals, amount } like the distribution form.
const lostAmountProblem = (value, label, { remaining, decimals, amount = String }) =>
  amountProblem(value, label, { remaining, decimals, tooMuch: `Only ${amount(remaining)} is left to record.` })

// Why "Record disposal" can't be saved yet ('' when it can), checked like the backend does.
export function disposalProblem(form = {}, options) {
  const problem = lostAmountProblem(form.quantity, 'How much was thrown away', options)
  if (problem) return problem
  if (!DISPOSAL_REASON_LABELS[form.reason]) return 'Choose why the food was thrown away.'
  if (textOf(form.note).length > 500) return 'Keep the note to 500 characters.'
  return ''
}

// Why "Record shortage" can't be saved yet ('' when it can).
export function shortageProblem(form = {}, options) {
  const problem = lostAmountProblem(form.quantity, 'How much was found missing', options)
  if (problem) return problem
  const reason = textOf(form.reason)
  if (!reason) return 'Say why this shortage was found.'
  if (reason.length > 300) return 'Keep the shortage reason to 300 characters.'
  if (textOf(form.note).length > 500) return 'Keep the note to 500 characters.'
  return ''
}

// The amount, reason and (if typed) note.
function lostFoodBody(form, reason) {
  const body = { quantity: Number(form.quantity), reason }
  if (textOf(form.note)) body.note = textOf(form.note)
  return body
}

// The body for POST /api/pickups/:id/outcome/disposals (reason is one of the list).
export const disposalBody = (form = {}) => lostFoodBody(form, form.reason)

// The body for POST /api/pickups/:id/outcome/shortages (reason is typed).
export const shortageBody = (form = {}) => lostFoodBody(form, textOf(form.reason))

// Disposals and shortages together, in the order they were recorded, as rows for the card.
export function lostRows(outcome, amount = String) {
  const row = (entry, disposal) => ({
    key: entry._id,
    kind: disposal ? 'disposal' : 'shortage',
    label: disposal ? 'Thrown away' : 'Found missing',
    day: dayLabel(dhakaDay(entry.at)),
    amount: amount(entry.quantity),
    reason: disposal ? (DISPOSAL_REASON_LABELS[entry.reason] || entry.reason) : entry.reason,
    note: entry.note || '',
    by: (entry.by && entry.by.name) || '',
    at: entry.at,
  })
  const rows = [
    ...((outcome && outcome.disposals) || []).map((entry) => row(entry, true)),
    ...((outcome && outcome.shortages) || []).map((entry) => row(entry, false)),
  ]
  return rows.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0))
}

// ---------- 4. Change requests: correction and destination change ----------
// An admin reviews each request. Nothing changes until one is approved.

export const REQUEST_TYPE_LABELS = {
  correction: 'Correction',
  destination_change: 'Destination change',
}

export const REQUEST_STATUS_LABELS = {
  pending: 'Waiting for an admin',
  approved: 'Approved',
  rejected: 'Rejected',
}

export const REQUEST_STATUS_STYLES = {
  pending: 'bg-amber-50 text-amber-800',
  approved: 'bg-emerald-50 text-emerald-800',
  rejected: 'bg-red-50 text-red-700',
}

// The "Request correction" form: every part can be ticked and given its corrected amount. Parts
// left unticked keep the amount they have now.
export function correctionForm(outcome) {
  const parts = (outcome && outcome.parts) || {}
  const names = Object.keys(OUTCOME_PART_LABELS)
  return {
    reason: '',
    checked: Object.fromEntries(names.map((part) => [part, false])),
    values: Object.fromEntries(names.map((part) => [part, String(parts[part] || 0)])),
  }
}

// The body for POST /api/pickups/:id/outcome-requests for a correction: only the ticked parts.
export function correctionBody(form) {
  const parts = {}
  for (const part of Object.keys(OUTCOME_PART_LABELS)) {
    if (form.checked && form.checked[part]) parts[part] = Number(form.values[part])
  }
  return { type: 'correction', reason: textOf(form.reason), parts }
}

// Why "Request correction" can't be sent yet ('' when it can), checked like the backend does.
export function correctionProblem(form, { delivered, decimals, amount = String }) {
  const chosen = Object.keys(OUTCOME_PART_LABELS).filter((part) => form.checked && form.checked[part])
  if (chosen.length === 0) return 'Tick at least one amount to correct.'
  let total = 0
  for (const part of chosen) {
    const label = OUTCOME_PART_LABELS[part]
    const value = Number(form.values[part])
    if (blank(form.values[part]) || !Number.isFinite(value) || value < 0) {
      return `${label} must be a number of 0 or more.`
    }
    if (!decimals && !Number.isInteger(value)) return `${label} must be a whole number.`
    total += value
  }
  total = round(total)
  if (total > delivered) {
    return `The corrected amounts add up to ${amount(total)}, which is more than the ${amount(delivered)} delivered.`
  }
  if (!chosen.some((part) => Number(form.values[part]) > 0)) return 'Enter at least one amount above 0.'
  const reason = textOf(form.reason)
  if (!reason) return 'Say why this change is needed.'
  if (reason.length > 1000) return 'Keep the reason to 1000 characters.'
  return ''
}

// The "Request destination change" form: who should receive the remaining food, how much, and why.
export function destinationForm(outcome) {
  const remaining = outcome && outcome.remaining
  return {
    reason: '',
    destinationCoordinator: '',
    quantity: remaining === undefined || remaining === null ? '' : String(remaining),
  }
}

// The body for POST /api/pickups/:id/outcome-requests for a destination change.
export function destinationBody(form) {
  return {
    type: 'destination_change',
    reason: textOf(form.reason),
    destinationCoordinator: form.destinationCoordinator,
    quantity: Number(form.quantity),
  }
}

// Why "Request destination change" can't be sent yet ('' when it can), checked like the backend does.
export function destinationProblem(form, { remaining, decimals, amount = String }) {
  if (!form.destinationCoordinator) return 'Choose the coordinator who should receive the food.'
  const tooMuch = `Only ${amount(remaining)} is still remaining.`
  const problem = amountProblem(form.quantity, 'How much should be moved', { remaining, decimals, tooMuch })
  if (problem) return problem
  const reason = textOf(form.reason)
  if (!reason) return 'Say why this change is needed.'
  if (reason.length > 1000) return 'Keep the reason to 1000 characters.'
  return ''
}

// What a request would change, in one line: "Accepted 3 kg, Disputed 1 kg" or
// "Move 2 kg to Street Meals". `amount(value, unit)` writes an amount with its unit.
export function requestSummary(request, amount = String) {
  const unit = request && request.delivery && request.delivery.unit
  if (request.type === 'correction') {
    const parts = request.parts || {}
    const changed = Object.keys(OUTCOME_PART_LABELS)
      .filter((part) => Number(parts[part]) > 0)
      .map((part) => `${OUTCOME_PART_LABELS[part]} ${amount(parts[part], unit)}`)
    return changed.length > 0 ? changed.join(', ') : 'No amounts named'
  }
  const destination = request.destinationCoordinator && request.destinationCoordinator.name
  return `Move ${amount(request.quantity, unit)} to ${destination || 'another coordinator'}`
}

// Requests as rows for the outcome card and the admin page.
export function requestRows(requests, amount = String) {
  return (requests || []).map((request) => ({
    key: request._id,
    type: request.type,
    typeLabel: REQUEST_TYPE_LABELS[request.type] || request.type,
    status: request.status,
    statusLabel: REQUEST_STATUS_LABELS[request.status] || request.status,
    statusClass: REQUEST_STATUS_STYLES[request.status] || 'bg-gray-100 text-gray-700',
    foodName: (request.delivery && request.delivery.foodName) || '',
    unit: request.delivery && request.delivery.unit,
    by: (request.requestedBy && request.requestedBy.name) || '',
    at: request.createdAt,
    reason: request.reason,
    what: requestSummary(request, amount),
    decision: request.decision
      ? {
          by: (request.decision.by && request.decision.by.name) || 'An admin',
          at: request.decision.at,
          note: request.decision.note || '',
        }
      : null,
  }))
}
