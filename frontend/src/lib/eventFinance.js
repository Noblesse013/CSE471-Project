// Event finance (#97). These lists must match the backend models:
// backend/models/Expense.js and backend/models/Contribution.js, plus the rules in
// backend/controllers/eventFinanceController.js. The server is still the source of truth; these
// values are only used to build the forms and to warn before an obviously invalid request is sent.

export const EXPENSE_CATEGORIES = [
  { value: 'food', label: 'Food' },
  { value: 'venue', label: 'Venue' },
  { value: 'decoration', label: 'Decoration' },
  { value: 'transport', label: 'Transport' },
  { value: 'entertainment', label: 'Entertainment' },
  { value: 'other', label: 'Other' },
]
export const EXPENSE_CATEGORY_LABELS = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.value, c.label]))

export const SPLIT_TYPES = [
  { value: 'equal', label: 'Split equally', hint: 'Each chosen organizer pays the same amount.' },
  { value: 'custom', label: 'Custom amounts', hint: 'Type exactly what each organizer owes; the amounts must add up to the expense.' },
  { value: 'percentage', label: 'By percentage', hint: 'Type each organizer’s percentage; they must add up to 100%.' },
]
export const SPLIT_TYPE_LABELS = Object.fromEntries(SPLIT_TYPES.map((s) => [s.value, s.label]))

export const CONTRIBUTOR_TYPES = [
  { value: 'guest', label: 'Guest' },
  { value: 'family', label: 'Family' },
  { value: 'friend', label: 'Friend' },
  { value: 'sponsor', label: 'Sponsor' },
  { value: 'organization', label: 'Organization' },
]
export const CONTRIBUTOR_TYPE_LABELS = Object.fromEntries(CONTRIBUTOR_TYPES.map((t) => [t.value, t.label]))

export const CONTRIBUTION_KINDS = [
  { value: 'cash', label: 'Cash' },
  { value: 'in_kind', label: 'In kind (goods or services)' },
  { value: 'sponsorship', label: 'Sponsorship' },
]
export const CONTRIBUTION_KIND_LABELS = Object.fromEntries(CONTRIBUTION_KINDS.map((k) => [k.value, k.label]))

// What the host can choose when marking a pledge received by hand. Must match
// Contribution.MANUAL_PAYMENT_METHODS. "sandbox_checkout" is not on it: only the shared checkout (#78)
// sets it, after the payment gateway confirmed the payment on the server.
export const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'mobile_banking', label: 'Mobile banking' },
]
export const PAYMENT_METHOD_LABELS = {
  ...Object.fromEntries(PAYMENT_METHODS.map((m) => [m.value, m.label])),
  sandbox_checkout: 'Paid online',
}

// cash and sponsorship carry money; in_kind is goods or services. Must match Contribution.MONEY_KINDS.
export const MONEY_KINDS = ['cash', 'sponsorship']
export const isMoneyKind = (kind) => MONEY_KINDS.includes(kind)

// A pledge can be paid online through the shared SSLCOMMERZ sandbox checkout (#78) when it is
// still open, carries money, and its amount is one the checkout takes (BDT 10 to 500,000, the same
// limits as backend/utils/checkout.js). The amount charged is always the pledged amount.
export const ONLINE_PAYMENT_MIN_BDT = 10
export const ONLINE_PAYMENT_MAX_BDT = 500000
export function canPayOnline(contribution) {
  if (!contribution || contribution.status !== 'pledged' || !isMoneyKind(contribution.kind)) return false
  const amount = Number(contribution.pledgedAmount)
  return Number.isFinite(amount) && amount >= ONLINE_PAYMENT_MIN_BDT && amount <= ONLINE_PAYMENT_MAX_BDT
}

// What to tell the host when "Pay online" can't open the payment page. Nothing is ever charged in
// that case, and the pledge stays open, so the message says so.
export function payOnlineErrorText(error) {
  const code = error && error.code
  if (code === 'CHECKOUT_UNAVAILABLE') {
    return 'The SSLCOMMERZ sandbox isn’t answering right now, so the payment page couldn’t open. Nothing was charged and the pledge is still open. Try again in a few minutes.'
  }
  if (code === 'PAYMENT_NOT_SET_UP') {
    return 'Online payment isn’t set up on this server yet (the SSLCOMMERZ sandbox keys are missing). Nothing was charged. You can still mark the pledge received by hand.'
  }
  const message = error && error.message ? error.message : 'The payment page couldn’t be opened.'
  return `${message} Nothing was charged.`
}

// Sponsorships come from sponsors or organizations (eventFinanceController.addContribution).
export const SPONSOR_TYPES = ['sponsor', 'organization']

// The backend accepts 1 to 10 share rows per expense.
export const MAX_SHARE_MEMBERS = 10

// ---------- Form checks ----------
// The same rules as eventFinanceController.js, so the host sees a clear message before anything
// is sent. Each builder returns the request body, or throws an Error whose message is for the host.

// "12.5" -> 12.5; "", "  ", "abc" -> null.
export function toNumber(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

const cents = (amount) => Math.round(amount * 100)
// Taka with at most 2 decimal places, the backend's readMoney() rule.
const hasPaisaOnly = (amount) => Math.abs(amount * 100 - Math.round(amount * 100)) <= 1e-6

// form: { title, category, amount, paidBy, splitType, notes } (text, as the inputs give it)
// participants: organizer names for an equal split; shares: [{ member, value }] for custom/percentage.
export function buildExpenseBody(form, { participants = [], shares = [] } = {}) {
  const amount = toNumber(form.amount)
  if (form.title.trim().length < 2) throw new Error('Give the expense a title (at least 2 characters).')
  if (!(amount > 0)) throw new Error('Enter an amount greater than 0.')
  if (!hasPaisaOnly(amount)) throw new Error('The amount can have at most 2 decimal places.')
  const body = {
    title: form.title.trim(),
    category: form.category,
    amount,
    paidBy: form.paidBy,
    splitType: form.splitType,
    notes: form.notes.trim(),
  }
  if (form.splitType === 'equal') {
    if (participants.length === 0) throw new Error('Choose at least one organizer to split the expense between.')
    return { ...body, participants }
  }
  if (shares.length === 0) throw new Error('Add at least one share.')
  const custom = form.splitType === 'custom'
  body.shares = shares.map((share) => {
    if (!share.member) throw new Error('Choose a member for every share.')
    const value = toNumber(share.value)
    if (value === null || value < 0) throw new Error('Enter a valid number for every share.')
    if (custom && !hasPaisaOnly(value)) throw new Error('Share amounts can have at most 2 decimal places.')
    if (!custom && value > 100) throw new Error('A percentage can be at most 100.')
    return { member: share.member, ...(custom ? { amount: value } : { percent: value }) }
  })
  if (new Set(body.shares.map((share) => share.member.toLowerCase())).size !== body.shares.length) {
    throw new Error('Each organizer can appear only once in the split.')
  }
  if (custom) {
    const total = body.shares.reduce((sum, share) => sum + cents(share.amount), 0)
    if (total !== cents(amount)) throw new Error('The custom amounts must add up to the expense amount.')
  } else {
    const percent = body.shares.reduce((sum, share) => sum + share.percent, 0)
    if (Math.abs(percent - 100) > 1e-6) throw new Error('The percentages must add up to 100%.')
  }
  return body
}

// form: { contributorName, contributorType, kind, amount, itemDescription, estimatedValue, note }
export function buildContributionBody(form) {
  const name = form.contributorName.trim()
  if (name.length < 2) throw new Error('Enter the contributor’s name (at least 2 characters).')
  if (form.kind === 'sponsorship' && !SPONSOR_TYPES.includes(form.contributorType)) {
    throw new Error('A sponsorship must come from a sponsor or an organization.')
  }
  const body = { contributorName: name, contributorType: form.contributorType, kind: form.kind, note: form.note.trim() }
  if (isMoneyKind(form.kind)) {
    const amount = toNumber(form.amount)
    if (!(amount > 0)) throw new Error('Enter a pledged amount greater than 0.')
    if (!hasPaisaOnly(amount)) throw new Error('The amount can have at most 2 decimal places.')
    return { ...body, amount }
  }
  const description = form.itemDescription.trim()
  if (description.length < 3) throw new Error('Describe the goods or services (at least 3 characters).')
  body.itemDescription = description
  const estimatedValue = toNumber(form.estimatedValue)
  if (estimatedValue !== null && estimatedValue < 0) throw new Error('The estimated value cannot be negative.')
  if (estimatedValue !== null && !hasPaisaOnly(estimatedValue)) throw new Error('The estimated value can have at most 2 decimal places.')
  if (estimatedValue !== null) body.estimatedValue = estimatedValue
  return body
}

// action: 'receive' or 'cancel'; form: { receivedAmount, paymentMethod, reason, note }
export function buildContributionDecision(action, contribution, form) {
  if (action === 'cancel') {
    const reason = form.reason.trim()
    if (!reason) throw new Error('Give a reason for cancelling the pledge.')
    return { status: 'cancelled', reason }
  }
  const body = { status: 'received' }
  if (isMoneyKind(contribution.kind)) {
    const received = toNumber(form.receivedAmount)
    if (!(received > 0)) throw new Error('Enter the amount received (more than 0).')
    if (!hasPaisaOnly(received)) throw new Error('The amount can have at most 2 decimal places.')
    if (!PAYMENT_METHODS.some((method) => method.value === form.paymentMethod)) throw new Error('Choose how the money was paid.')
    body.receivedAmount = received
    body.paymentMethod = form.paymentMethod
  }
  if (form.note.trim()) body.note = form.note.trim()
  return body
}
