// Run with `npm test` in frontend/ (Node's own test runner, no browser needed).
// The event finance forms (#97) must refuse what the backend refuses, with a message for the host.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  PAYMENT_METHODS, PAYMENT_METHOD_LABELS, buildContributionBody, buildContributionDecision, buildExpenseBody, toNumber,
  canPayOnline, payOnlineErrorText,
} from './eventFinance.js'

const expenseForm = (overrides = {}) => ({
  title: ' Venue deposit ', category: 'venue', amount: '9000', paidBy: 'Tareq', splitType: 'equal', notes: '', ...overrides,
})
const contributionForm = (overrides = {}) => ({
  contributorName: ' Shahana ', contributorType: 'family', kind: 'cash', amount: '15000', itemDescription: '', estimatedValue: '', note: '', ...overrides,
})
const decisionForm = (overrides = {}) => ({ receivedAmount: '15000', paymentMethod: 'cash', reason: '', note: '', ...overrides })

describe('toNumber', () => {
  test('reads typed numbers and refuses blanks and text', () => {
    assert.equal(toNumber('12.5'), 12.5)
    assert.equal(toNumber(' 0 '), 0)
    assert.equal(toNumber(''), null)
    assert.equal(toNumber('   '), null)
    assert.equal(toNumber('abc'), null)
    assert.equal(toNumber(undefined), null)
  })
})

describe('buildExpenseBody', () => {
  test('equal split: sends the chosen organizers', () => {
    assert.deepEqual(buildExpenseBody(expenseForm(), { participants: ['Tareq', 'Rumana'] }), {
      title: 'Venue deposit', category: 'venue', amount: 9000, paidBy: 'Tareq', splitType: 'equal', notes: '', participants: ['Tareq', 'Rumana'],
    })
    assert.throws(() => buildExpenseBody(expenseForm(), { participants: [] }), /at least one organizer/)
  })

  test('custom split: amounts must add up to the expense, to the paisa', () => {
    const shares = [{ member: 'Tareq', value: '4500.50' }, { member: 'Rumana', value: '4499.50' }]
    const body = buildExpenseBody(expenseForm({ splitType: 'custom' }), { shares })
    assert.deepEqual(body.shares, [{ member: 'Tareq', amount: 4500.5 }, { member: 'Rumana', amount: 4499.5 }])
    assert.throws(
      () => buildExpenseBody(expenseForm({ splitType: 'custom' }), { shares: [{ member: 'Tareq', value: '4500' }, { member: 'Rumana', value: '4499' }] }),
      /add up to the expense amount/,
    )
    assert.throws(
      () => buildExpenseBody(expenseForm({ splitType: 'custom', amount: '10' }), { shares: [{ member: 'Tareq', value: '9.999' }, { member: 'Rumana', value: '0.001' }] }),
      /2 decimal places/,
    )
  })

  test('percentage split: must add up to 100, each at most 100', () => {
    const shares = [{ member: 'Tareq', value: '33.33' }, { member: 'Rumana', value: '33.33' }, { member: 'Arif', value: '33.34' }]
    assert.deepEqual(buildExpenseBody(expenseForm({ splitType: 'percentage' }), { shares }).shares.map((s) => s.percent), [33.33, 33.33, 33.34])
    assert.throws(() => buildExpenseBody(expenseForm({ splitType: 'percentage' }), { shares: shares.slice(0, 2) }), /add up to 100%/)
    assert.throws(() => buildExpenseBody(expenseForm({ splitType: 'percentage' }), { shares: [{ member: 'Tareq', value: '150' }] }), /at most 100/)
  })

  test('refuses a missing title, a bad amount, blank shares and repeated members', () => {
    assert.throws(() => buildExpenseBody(expenseForm({ title: ' x ' }), { participants: ['Tareq'] }), /title/)
    for (const amount of ['', '0', '-5', 'abc']) {
      assert.throws(() => buildExpenseBody(expenseForm({ amount }), { participants: ['Tareq'] }), /greater than 0/, amount)
    }
    assert.throws(() => buildExpenseBody(expenseForm({ amount: '10.005' }), { participants: ['Tareq'] }), /2 decimal places/)
    assert.throws(() => buildExpenseBody(expenseForm({ splitType: 'custom' }), { shares: [] }), /at least one share/)
    assert.throws(() => buildExpenseBody(expenseForm({ splitType: 'custom' }), { shares: [{ member: '', value: '9000' }] }), /member for every share/)
    assert.throws(() => buildExpenseBody(expenseForm({ splitType: 'custom' }), { shares: [{ member: 'Tareq', value: '' }] }), /valid number/)
    assert.throws(
      () => buildExpenseBody(expenseForm({ splitType: 'custom' }), { shares: [{ member: 'Tareq', value: '4500' }, { member: 'tareq', value: '4500' }] }),
      /only once/,
    )
  })
})

describe('buildContributionBody', () => {
  test('cash and sponsorship pledges carry an amount', () => {
    assert.deepEqual(buildContributionBody(contributionForm()), {
      contributorName: 'Shahana', contributorType: 'family', kind: 'cash', note: '', amount: 15000,
    })
    const sponsor = buildContributionBody(contributionForm({ kind: 'sponsorship', contributorType: 'organization' }))
    assert.equal(sponsor.amount, 15000)
    assert.throws(() => buildContributionBody(contributionForm({ kind: 'sponsorship', contributorType: 'friend' })), /sponsor or an organization/)
    assert.throws(() => buildContributionBody(contributionForm({ amount: '0' })), /greater than 0/)
    assert.throws(() => buildContributionBody(contributionForm({ amount: '1.234' })), /2 decimal places/)
  })

  test('in-kind gifts carry a description and an optional estimate, never an amount', () => {
    const goods = buildContributionBody(contributionForm({ kind: 'in_kind', amount: '999', itemDescription: ' 20 kg rice ', estimatedValue: '1600' }))
    assert.deepEqual(goods, {
      contributorName: 'Shahana', contributorType: 'family', kind: 'in_kind', note: '', itemDescription: '20 kg rice', estimatedValue: 1600,
    })
    assert.equal('amount' in goods, false)
    assert.equal('estimatedValue' in buildContributionBody(contributionForm({ kind: 'in_kind', itemDescription: 'Sound system' })), false)
    assert.throws(() => buildContributionBody(contributionForm({ kind: 'in_kind', itemDescription: 'ab' })), /Describe the goods/)
    assert.throws(() => buildContributionBody(contributionForm({ kind: 'in_kind', itemDescription: 'Rice', estimatedValue: '-1' })), /negative/)
  })

  test('needs a name', () => {
    assert.throws(() => buildContributionBody(contributionForm({ contributorName: ' A ' })), /name/)
  })
})

describe('buildContributionDecision', () => {
  const cash = { kind: 'cash' }
  const goods = { kind: 'in_kind' }

  test('receiving money needs the amount and how it was paid', () => {
    assert.deepEqual(buildContributionDecision('receive', cash, decisionForm({ note: ' thanks ' })), {
      status: 'received', receivedAmount: 15000, paymentMethod: 'cash', note: 'thanks',
    })
    assert.throws(() => buildContributionDecision('receive', cash, decisionForm({ receivedAmount: '0' })), /more than 0/)
    assert.throws(() => buildContributionDecision('receive', cash, decisionForm({ receivedAmount: '' })), /more than 0/)
  })

  test('the host can never mark money as paid through the online checkout', () => {
    assert.equal(PAYMENT_METHODS.some((m) => m.value === 'sandbox_checkout'), false)
    assert.throws(() => buildContributionDecision('receive', cash, decisionForm({ paymentMethod: 'sandbox_checkout' })), /how the money was paid/)
    assert.equal(PAYMENT_METHOD_LABELS.sandbox_checkout, 'Paid online', 'an online payment is still labelled in the list')
  })

  test('receiving goods sends no amount; cancelling needs a reason', () => {
    assert.deepEqual(buildContributionDecision('receive', goods, decisionForm()), { status: 'received' })
    assert.deepEqual(buildContributionDecision('cancel', cash, decisionForm({ reason: ' Changed plans ' })), { status: 'cancelled', reason: 'Changed plans' })
    assert.throws(() => buildContributionDecision('cancel', cash, decisionForm()), /reason/)
  })
})

describe('canPayOnline (#97 Pay online)', () => {
  const open = (overrides = {}) => ({ status: 'pledged', kind: 'cash', pledgedAmount: 15000, ...overrides })
  test('open cash and sponsorship pledges the checkout can take', () => {
    assert.equal(canPayOnline(open()), true)
    assert.equal(canPayOnline(open({ kind: 'sponsorship' })), true)
    assert.equal(canPayOnline(open({ pledgedAmount: 10 })), true)
    assert.equal(canPayOnline(open({ pledgedAmount: 500000 })), true)
  })
  test('not for goods, closed pledges, or amounts outside BDT 10 to 500,000', () => {
    assert.equal(canPayOnline(open({ kind: 'in_kind', pledgedAmount: null })), false)
    assert.equal(canPayOnline(open({ status: 'received' })), false)
    assert.equal(canPayOnline(open({ status: 'cancelled' })), false)
    assert.equal(canPayOnline(open({ pledgedAmount: 9.99 })), false)
    assert.equal(canPayOnline(open({ pledgedAmount: 500001 })), false)
    assert.equal(canPayOnline(null), false)
  })
  test('a pledge paid online is labelled as such', () => {
    assert.equal(PAYMENT_METHOD_LABELS.sandbox_checkout, 'Paid online')
    assert.ok(!PAYMENT_METHODS.some((m) => m.value === 'sandbox_checkout'), 'the host cannot pick it by hand')
  })
})

describe('payOnlineErrorText (#97 Pay online)', () => {
  test('the gateway not answering: says nothing was charged and the pledge is still open', () => {
    const text = payOnlineErrorText({ code: 'CHECKOUT_UNAVAILABLE', message: "The payment page isn't answering right now." })
    assert.match(text, /sandbox isn’t answering/)
    assert.match(text, /Nothing was charged and the pledge is still open/)
  })
  test('no sandbox keys on the server: points to marking it received by hand', () => {
    assert.match(payOnlineErrorText({ code: 'PAYMENT_NOT_SET_UP', message: 'x' }), /isn’t set up.*mark the pledge received by hand/)
  })
  test('anything else keeps the server message', () => {
    assert.equal(payOnlineErrorText({ code: 'CONTRIBUTION_NOT_OPEN', message: 'This contribution is already received.' }),
      'This contribution is already received. Nothing was charged.')
    assert.equal(payOnlineErrorText(null), 'The payment page couldn’t be opened. Nothing was charged.')
  })
})
