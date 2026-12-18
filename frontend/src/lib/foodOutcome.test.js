import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  arrivalAmounts, arrivalBody, arrivalProblem, arrivalSummary, confirmationDetails, correctionBody, correctionForm,
  correctionProblem, dayLabel, destinationBody, destinationForm, destinationProblem, dhakaDay, DISPOSAL_REASON_LABELS,
  disposalBody, disposalProblem, distributionBody, distributionProblem, distributionRows, distributionSummary, lostRows,
  outcomeFoodLine, outcomeHeadline, outcomeRows, peopleText, requestRows, requestSummary, shortageBody, shortageProblem,
} from './foodOutcome.js'

const ZERO = { shortage: 0, accepted: 0, distributed: 0, rejectedUnsafe: 0, disputed: 0, disposed: 0, redirected: 0 }
const delivered = (overrides = {}) => ({
  recorded: true,
  status: 'awaiting',
  category: 'orphanage',
  unit: 'kg',
  delivered: 20,
  remaining: 20,
  parts: { ...ZERO },
  coordinator: { name: 'Hope Orphanage' },
  ...overrides,
})
const kg = (n) => `${n} kg`

test('rows: delivered, only the parts with something in them, then what is still to record', () => {
  assert.deepEqual(outcomeRows(null), [])
  assert.deepEqual(outcomeRows({ recorded: false }), [])
  assert.deepEqual(outcomeRows(delivered()).map((row) => [row.label, row.quantity]), [
    ['Delivered', 20],
    ['Still to record', 20],
  ])
  const partly = delivered({ status: 'in_progress', remaining: 2, parts: { ...ZERO, accepted: 15, disputed: 3 } })
  assert.deepEqual(outcomeRows(partly).map((row) => [row.label, row.quantity]), [
    ['Delivered', 20],
    ['Accepted', 15],
    ['Disputed', 3],
    ['Still to record', 2],
  ])
})

test('headline: worded for an orphanage or a street team, and by how much is recorded', () => {
  assert.equal(outcomeHeadline(null), null)
  assert.equal(outcomeHeadline({ recorded: false }), null)

  const orphanage = outcomeHeadline(delivered(), kg)
  assert.equal(orphanage.title, 'Not confirmed yet')
  assert.match(orphanage.text, /^Hope Orphanage hasn't recorded how much arrived and was accepted/)

  const street = outcomeHeadline(delivered({ category: 'street', coordinator: { name: 'Street Meals' } }), kg)
  assert.equal(street.title, 'No distribution recorded yet')
  assert.match(street.text, /^Street Meals hasn't recorded how much was handed out/)

  assert.equal(outcomeHeadline(delivered({ category: 'unclassified', coordinator: null }), kg).title, 'Not recorded yet')
  assert.equal(outcomeHeadline(delivered({ status: 'in_progress', remaining: 2 }), kg).text, '2 kg still to record.')
  const done = outcomeHeadline(delivered({ status: 'complete', remaining: 0 }), kg)
  assert.deepEqual([done.tone, done.title, done.text], ['green', 'All recorded', 'Every part of the 20 kg is accounted for.'])

  // The orphanage that may confirm is asked to, in its own words.
  const own = outcomeHeadline(delivered({ actions: { confirm: true } }), kg)
  assert.equal(own.text, 'Record how much arrived and how much you accepted.')
})

const form = (overrides = {}) => ({
  received: '20', accepted: '20', rejectedUnsafe: '', safetyReason: '', disputed: '', disputeReason: '', disputeDetails: '', note: '',
  ...overrides,
})
const check = (overrides, options = {}) => arrivalProblem(form(overrides), { delivered: 20, decimals: true, amount: kg, ...options })

test('arrival amounts: what didn\'t arrive is the shortage, and what isn\'t decided stays', () => {
  const partly = arrivalAmounts(form({ received: '18', accepted: '12', disputed: '3' }), 20)
  assert.deepEqual(
    [partly.received, partly.accepted, partly.rejectedUnsafe, partly.disputed, partly.shortage, partly.undecided],
    [18, 12, 0, 3, 2, 3],
  )
  assert.equal(arrivalAmounts(form({ received: '0.3', accepted: '0.1', rejectedUnsafe: '0.2' }), 0.3).undecided, 0)
  // Amounts that don't add up leave nothing to show yet.
  assert.equal(arrivalAmounts(form({ received: '10', accepted: '11' }), 20).undecided, null)
  assert.equal(arrivalAmounts(form({ received: '' }), 20).shortage, null)
  assert.equal(arrivalSummary(partly, kg), 'Accepted 12 kg, 3 kg disputed, 3 kg not decided yet, 2 kg didn\'t arrive.')
  assert.equal(arrivalSummary(arrivalAmounts(form(), 20), kg), 'Accepted 20 kg.')
  assert.equal(arrivalSummary(arrivalAmounts(form({ accepted: '30' }), 20), kg), '')
})

test('arrival problems are explained like the backend does', () => {
  assert.equal(check({}), '')
  assert.equal(check({ received: '' }), 'Enter how much arrived.')
  assert.equal(check({ received: '-1' }), 'How much arrived must be a number of 0 or more.')
  assert.equal(check({ accepted: 'abc' }), 'Accepted must be a number of 0 or more.')
  assert.equal(check({ received: '21' }), 'How much arrived can\'t be more than the 20 kg delivered.')
  assert.equal(
    check({ received: '10', accepted: '8', disputed: '3', disputeReason: 'other', disputeDetails: 'Two boxes missing' }),
    'Accepted, rejected and disputed add up to 11 kg, which is more than the 10 kg that arrived.',
  )
  assert.equal(check({ received: '11.5', accepted: '' }, { delivered: 12, decimals: false }), 'How much arrived must be a whole number.')
  assert.equal(check({ accepted: '18', rejectedUnsafe: '2' }), 'Say why the food was rejected as unsafe.')
  assert.equal(check({ accepted: '18', disputed: '2', disputeDetails: 'Cold' }), 'Choose a reason for the dispute.')
  assert.equal(check({ accepted: '18', disputed: '2', disputeReason: 'quality_issue' }), 'Describe what is disputed.')
})

test('the confirm body sends numbers, and a reason only with its amount', () => {
  assert.deepEqual(
    arrivalBody(form({ accepted: '15', disputed: '3', disputeReason: 'quality_issue', disputeDetails: ' Cold rice ', safetyReason: 'Left over', note: ' ' })),
    { received: 20, accepted: 15, rejectedUnsafe: 0, disputed: 3, disputeReason: 'quality_issue', disputeDetails: 'Cold rice' },
  )
  assert.deepEqual(
    arrivalBody(form({ accepted: '17', rejectedUnsafe: '3', safetyReason: ' Smelled sour ', note: ' Served at lunch ' })),
    { received: 20, accepted: 17, rejectedUnsafe: 3, disputed: 0, safetyReason: 'Smelled sour', note: 'Served at lunch' },
  )
})

test('confirmation details: what arrived, then the reasons and note that were given', () => {
  assert.deepEqual(confirmationDetails(delivered(), kg), [])
  const confirmed = delivered({
    confirmation: { received: 18, safetyReason: 'Smelled sour', disputeReason: 'quality_issue', disputeDetails: 'Cold rice', note: null },
  })
  assert.deepEqual(confirmationDetails(confirmed, kg).map((row) => [row.label, row.text]), [
    ['Arrived', '18 kg'],
    ['Why it was unsafe', 'Smelled sour'],
    ['Dispute', 'Quality problem: Cold rice'],
  ])
})

// Street distribution (Round 3): Street Meals got 20 kg on 12 Dec; "today" is 14 Dec.
const street = (overrides = {}) => delivered({
  category: 'street', coordinator: { name: 'Street Meals' }, deliveredAt: '2026-12-12T05:00:00Z', peopleServed: 0, distributions: [],
  ...overrides,
})
const handout = (overrides = {}) => ({ quantity: '8', peopleServed: '40', area: 'Kamalapur station', distributedOn: '2026-12-13', ...overrides })
const checkHandout = (overrides, options = {}) => distributionProblem(
  handout(overrides),
  { remaining: 20, decimals: true, deliveredOn: '2026-12-12', today: '2026-12-14', amount: kg, ...options },
)

test('headline: the street team that may record is asked to, in its own words', () => {
  const own = outcomeHeadline(street({ actions: { confirm: false, distribute: true } }), kg)
  assert.equal(own.title, 'No distribution recorded yet')
  assert.equal(own.text, 'Record each time you hand out this food: how much, to about how many people, and where.')
})

test('distribution problems are explained like the backend does', () => {
  assert.equal(checkHandout({}), '')
  assert.equal(checkHandout({ quantity: '' }), 'Enter how much you handed out.')
  assert.equal(checkHandout({ quantity: '0' }), 'How much you handed out must be a number more than 0.')
  assert.equal(checkHandout({ quantity: '2.5' }, { decimals: false }), 'How much you handed out must be a whole number.')
  assert.equal(checkHandout({ quantity: '21' }), 'Only 20 kg is left to record.')
  assert.equal(checkHandout({ peopleServed: '' }), 'Enter about how many people you gave food to.')
  for (const peopleServed of ['0', '2.5', '10001']) {
    assert.equal(checkHandout({ peopleServed }), 'About how many people must be a whole number from 1 to 10,000.', peopleServed)
  }
  assert.equal(checkHandout({ area: '  ' }), 'Enter the area where you handed it out.')
  assert.equal(checkHandout({ area: 'Call 01712-345678' }), 'Leave phone numbers and email addresses out of the area: only totals are recorded.')
  assert.equal(checkHandout({ area: 'Road 12, House 34' }), '')
  assert.equal(checkHandout({ distributedOn: '' }), 'Choose the day you handed it out.')
  assert.equal(checkHandout({ distributedOn: '2026-12-15' }), 'The date can\'t be in the future.')
  assert.equal(checkHandout({ distributedOn: '2026-12-11' }), 'The date can\'t be before the food was delivered on 12 Dec 2026.')
})

test('the distribution body sends the four totals and nothing else', () => {
  assert.deepEqual(
    distributionBody({ ...handout({ area: '  Kamalapur station ' }), note: 'not sent' }),
    { quantity: 8, peopleServed: 40, area: 'Kamalapur station', distributedOn: '2026-12-13' },
  )
})

test('the running total: this entry, then the totals once it is saved', () => {
  const partly = street({ status: 'in_progress', remaining: 13, peopleServed: 30, parts: { ...ZERO, distributed: 7 } })
  assert.deepEqual(distributionSummary(handout(), partly, kg), {
    entry: '8 kg to about 40 people in Kamalapur station.',
    total: 'In total: 15 of 20 kg handed out, to about 70 people.',
    left: '5 kg left to record.',
  })
  assert.deepEqual(distributionSummary(handout({ quantity: '13', peopleServed: '1', area: '' }), partly, kg), {
    entry: '13 kg to about 1 person.',
    total: 'In total: all 20 kg handed out, to about 31 people.',
    left: 'Nothing left to record.',
  })
  assert.equal(distributionSummary(handout({ quantity: '14' }), partly, kg), null, 'more than remains')
  assert.equal(distributionSummary(handout({ peopleServed: '' }), partly, kg), null)
})

test('distribution rows, and days in Dhaka time', () => {
  assert.equal(dhakaDay('2026-12-12T18:30:00Z'), '2026-12-13', '00:30 in Dhaka is already the next day')
  assert.equal(dayLabel('2026-12-13'), '13 Dec 2026')
  assert.equal(peopleText(1), 'about 1 person')
  const entry = { _id: 'a1', quantity: 8, peopleServed: 40, area: 'Kamalapur station', distributedOn: '2026-12-13' }
  assert.deepEqual(distributionRows(street({ distributions: [entry] }), kg), [
    { key: 'a1', day: '13 Dec 2026', area: 'Kamalapur station', amount: '8 kg', people: 'about 40 people' },
  ])
  assert.deepEqual(distributionRows(null), [])
})

// Lost food (Round 4): disposal and later shortages.
const lostForm = (overrides = {}) => ({ quantity: '2', reason: 'spoiled', note: '', ...overrides })
const checkDisposal = (overrides, options = {}) => disposalProblem(
  lostForm(overrides),
  { remaining: 5, decimals: true, amount: kg, ...options },
)
const checkShortage = (overrides, options = {}) => shortageProblem(
  lostForm({ reason: 'left behind at the kitchen', ...overrides }),
  { remaining: 5, decimals: true, amount: kg, ...options },
)

test('the four disposal reasons have words, and problems are explained like the backend', () => {
  assert.deepEqual(DISPOSAL_REASON_LABELS, {
    spoiled: 'Spoiled', unsafe: 'Unsafe to eat', expired: 'Past its date', other: 'Something else',
  })
  assert.equal(checkDisposal({}), '')
  assert.equal(checkDisposal({ quantity: '' }), 'Enter how much was thrown away.')
  assert.equal(checkDisposal({ quantity: '0' }), 'How much was thrown away must be a number more than 0.')
  assert.equal(checkDisposal({ quantity: '2.5' }, { decimals: false }), 'How much was thrown away must be a whole number.')
  assert.equal(checkDisposal({ quantity: '6' }), 'Only 5 kg is left to record.')
  assert.equal(checkDisposal({ reason: '' }), 'Choose why the food was thrown away.')
  assert.equal(checkDisposal({ reason: 'smelly' }), 'Choose why the food was thrown away.')
  assert.equal(checkDisposal({ note: 'x'.repeat(501) }), 'Keep the note to 500 characters.')
})

test('shortage problems: a reason is required, then an optional note', () => {
  assert.equal(checkShortage({}), '')
  assert.equal(checkShortage({ quantity: '' }), 'Enter how much was found missing.')
  assert.equal(checkShortage({ quantity: '-1' }), 'How much was found missing must be a number more than 0.')
  assert.equal(checkShortage({ quantity: '2.5' }, { decimals: false }), 'How much was found missing must be a whole number.')
  assert.equal(checkShortage({ quantity: '9' }), 'Only 5 kg is left to record.')
  assert.equal(checkShortage({ reason: '  ' }), 'Say why this shortage was found.')
  assert.equal(checkShortage({ reason: 'x'.repeat(301) }), 'Keep the shortage reason to 300 characters.')
  assert.equal(checkShortage({ note: 'x'.repeat(501) }), 'Keep the note to 500 characters.')
})

test('the lost food bodies send numbers and trimmed words, and drop an empty note', () => {
  assert.deepEqual(disposalBody(lostForm({ quantity: '1.5', reason: 'expired', note: ' left in the sun ' })), {
    quantity: 1.5, reason: 'expired', note: 'left in the sun',
  })
  assert.deepEqual(disposalBody(lostForm({ note: '   ' })), { quantity: 2, reason: 'spoiled' })
  assert.deepEqual(shortageBody(lostForm({ quantity: '3', reason: ' box missing ', note: 'checked the van' })), {
    quantity: 3, reason: 'box missing', note: 'checked the van',
  })
  assert.deepEqual(shortageBody(lostForm({ reason: 'box missing', note: '' })), { quantity: 2, reason: 'box missing' })
})

test('lost rows put disposals and shortages in the order they were recorded', () => {
  const outcome = delivered({
    disposals: [{
      _id: 'd1', quantity: 1, reason: 'spoiled', note: 'left in the sun',
      by: { name: 'Hope Orphanage' }, at: '2026-12-12T07:00:00Z',
    }],
    shortages: [{
      _id: 's1', quantity: 2, reason: 'left behind at the kitchen', note: null,
      by: { name: 'Hope Orphanage' }, at: '2026-12-12T06:00:00Z',
    }],
  })
  assert.deepEqual(
    lostRows(outcome, kg).map((row) => [row.kind, row.label, row.amount, row.reason, row.day, row.by]),
    [
      ['shortage', 'Found missing', '2 kg', 'left behind at the kitchen', '12 Dec 2026', 'Hope Orphanage'],
      ['disposal', 'Thrown away', '1 kg', 'Spoiled', '12 Dec 2026', 'Hope Orphanage'],
    ],
  )
  assert.equal(lostRows(outcome, kg)[1].note, 'left in the sun')
  assert.deepEqual(lostRows(null), [])
})

// Corrections and destination changes (Round 6).
const partly = delivered({ parts: { ...ZERO, accepted: 14, disputed: 1 } })
const correction = (overrides = {}) => ({
  ...correctionForm(partly),
  checked: { ...correctionForm(partly).checked, accepted: true },
  values: { ...correctionForm(partly).values, accepted: '13' },
  reason: 'The kitchen counted the wrong amount.',
  ...overrides,
})
const checkCorrection = (overrides, options = {}) => correctionProblem(
  correction(overrides),
  { delivered: 20, decimals: true, amount: kg, ...options },
)
const destination = (overrides = {}) => ({
  ...destinationForm(delivered({ remaining: 5 })),
  destinationCoordinator: 'd2',
  reason: 'The orphanage is full.',
  ...overrides,
})
const checkDestination = (overrides, options = {}) => destinationProblem(
  destination(overrides),
  { remaining: 5, decimals: true, amount: kg, ...options },
)

test('the correction form starts unticked with the current amounts, and only ticked parts are sent', () => {
  const form = correctionForm(partly)
  assert.equal(form.reason, '')
  assert.deepEqual(form.checked, {
    accepted: false, distributed: false, shortage: false, disputed: false, rejectedUnsafe: false, disposed: false, redirected: false,
  })
  assert.equal(form.values.accepted, '14')
  assert.equal(form.values.disputed, '1')
  assert.equal(form.values.shortage, '0')

  assert.deepEqual(correctionBody(correction({ reason: '  wrong count  ', values: { ...correction().values, accepted: ' 12.5 ' } })), {
    type: 'correction',
    reason: 'wrong count',
    parts: { accepted: 12.5 },
  })
  const both = correction({
    checked: { ...correction().checked, disputed: true },
    values: { ...correction().values, accepted: '12', disputed: '2' },
  })
  assert.deepEqual(correctionBody(both).parts, { accepted: 12, disputed: 2 })
})

test('correction problems: a ticked part, valid numbers, no more than delivered, then a reason', () => {
  assert.equal(checkCorrection({}), '')
  assert.equal(checkCorrection({ checked: {} }), 'Tick at least one amount to correct.')
  assert.equal(checkCorrection({ values: { ...correction().values, accepted: '' } }), 'Accepted must be a number of 0 or more.')
  assert.equal(checkCorrection({ values: { ...correction().values, accepted: '-1' } }), 'Accepted must be a number of 0 or more.')
  assert.equal(checkCorrection({ values: { ...correction().values, accepted: '1.5' } }, { decimals: false }), 'Accepted must be a whole number.')
  assert.equal(
    checkCorrection({ values: { ...correction().values, accepted: '25' } }),
    'The corrected amounts add up to 25 kg, which is more than the 20 kg delivered.',
  )
  assert.equal(checkCorrection({ values: { ...correction().values, accepted: '0' } }), 'Enter at least one amount above 0.')
  assert.equal(checkCorrection({ reason: '  ' }), 'Say why this change is needed.')
  assert.equal(checkCorrection({ reason: 'x'.repeat(1001) }), 'Keep the reason to 1000 characters.')
  // Zero can be one of several named parts, as long as another is above zero.
  assert.equal(checkCorrection({
    checked: { ...correction().checked, disputed: true },
    values: { ...correction().values, accepted: '20', disputed: '0' },
  }), '')
})

test('the destination form starts with all that remains, and sends the coordinator and amount', () => {
  const form = destinationForm(delivered({ remaining: 5 }))
  assert.deepEqual(form, { reason: '', destinationCoordinator: '', quantity: '5' })
  assert.deepEqual(destinationForm(delivered({ remaining: null })).quantity, '')
  assert.deepEqual(destinationBody(destination({ quantity: ' 2.5 ' })), {
    type: 'destination_change',
    reason: 'The orphanage is full.',
    destinationCoordinator: 'd2',
    quantity: 2.5,
  })
})

test('destination problems: a coordinator, an amount within what remains, then a reason', () => {
  assert.equal(checkDestination({}), '')
  assert.equal(checkDestination({ destinationCoordinator: '' }), 'Choose the coordinator who should receive the food.')
  assert.equal(checkDestination({ quantity: '' }), 'Enter how much should be moved.')
  assert.equal(checkDestination({ quantity: '0' }), 'How much should be moved must be a number more than 0.')
  assert.equal(checkDestination({ quantity: '-1' }), 'How much should be moved must be a number more than 0.')
  assert.equal(checkDestination({ quantity: '1.5' }, { decimals: false }), 'How much should be moved must be a whole number.')
  assert.equal(checkDestination({ quantity: '6' }), 'Only 5 kg is still remaining.')
  assert.equal(checkDestination({ reason: ' ' }), 'Say why this change is needed.')
  assert.equal(checkDestination({ reason: 'x'.repeat(1001) }), 'Keep the reason to 1000 characters.')
})

test('request summaries and rows: what would change, who asked, and the admin decision', () => {
  const correctionRequest = {
    type: 'correction',
    parts: { ...ZERO, accepted: 14, disputed: 1 },
    delivery: { foodName: 'Chicken biryani', unit: 'kg' },
  }
  assert.equal(requestSummary(correctionRequest, kg), 'Accepted 14 kg, Disputed 1 kg')
  assert.equal(requestSummary({ type: 'correction', parts: {} }, kg), 'No amounts named')
  assert.equal(
    requestSummary({
      type: 'destination_change',
      quantity: 2,
      destinationCoordinator: { name: 'Street Meals' },
      delivery: { unit: 'kg' },
    }, kg),
    'Move 2 kg to Street Meals',
  )
  assert.equal(requestSummary({ type: 'destination_change', quantity: 2, delivery: { unit: 'kg' } }, kg), 'Move 2 kg to another coordinator')

  const rows = requestRows([
    {
      _id: 'r1',
      type: 'correction',
      status: 'pending',
      reason: 'The kitchen counted the wrong amount.',
      parts: { accepted: 14 },
      requestedBy: { name: 'Dana Donor' },
      createdAt: '2026-12-12T06:00:00Z',
      decision: null,
      delivery: { foodName: 'Chicken biryani', unit: 'kg' },
    },
    {
      _id: 'r2',
      type: 'destination_change',
      status: 'approved',
      reason: 'The orphanage is full.',
      quantity: 2,
      destinationCoordinator: { name: 'Street Meals' },
      requestedBy: { name: 'Hope Orphanage' },
      createdAt: '2026-12-12T07:00:00Z',
      decision: { by: { name: 'Ada Admin' }, at: '2026-12-12T08:00:00Z', note: 'Checked and approved.' },
      delivery: { foodName: 'Chicken biryani', unit: 'kg' },
    },
  ], kg)
  assert.deepEqual(rows.map((row) => [row.key, row.typeLabel, row.statusLabel, row.by, row.what]), [
    ['r1', 'Correction', 'Waiting for an admin', 'Dana Donor', 'Accepted 14 kg'],
    ['r2', 'Destination change', 'Approved', 'Hope Orphanage', 'Move 2 kg to Street Meals'],
  ])
  assert.equal(rows[0].decision, null)
  assert.match(rows[0].statusClass, /amber/)
  assert.match(rows[1].statusClass, /emerald/)
  assert.deepEqual(rows[1].decision, { by: 'Ada Admin', at: '2026-12-12T08:00:00Z', note: 'Checked and approved.' })
  assert.deepEqual(requestRows(null), [])
})

test('the outcome page names the food, who gave it and who received it', () => {
  const outcome = { foodName: 'Chicken biryani', donor: { name: 'Dana Donor' }, coordinator: { name: 'Hope Orphanage' } }
  assert.equal(outcomeFoodLine(outcome), 'Chicken biryani · from Dana Donor to Hope Orphanage')
  assert.equal(outcomeFoodLine({ ...outcome, donor: null }), 'Chicken biryani · to Hope Orphanage')
  assert.equal(outcomeFoodLine({ ...outcome, coordinator: null }), 'Chicken biryani · from Dana Donor')
  assert.equal(outcomeFoodLine({ foodName: '' }), 'Food')
  assert.equal(outcomeFoodLine(null), '')
})
