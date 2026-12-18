import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatDhaka, formatTaka } from '../lib/events.js'
import {
  EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, SPLIT_TYPES, SPLIT_TYPE_LABELS,
  CONTRIBUTOR_TYPES, CONTRIBUTOR_TYPE_LABELS, CONTRIBUTION_KINDS, CONTRIBUTION_KIND_LABELS,
  PAYMENT_METHODS, PAYMENT_METHOD_LABELS, MAX_SHARE_MEMBERS, isMoneyKind, canPayOnline, payOnlineErrorText,
  buildExpenseBody, buildContributionBody, buildContributionDecision,
} from '../lib/eventFinance.js'

// Event finances (#97): expenses with equal/custom/percentage splits and a budget summary, who owes
// whom (#financial balances), and cash/in-kind/sponsorship contributions whose pledges stay separate
// from the money actually received. Everything calls the owner-only event finance API from
// backend/controllers/eventFinanceController.js. "Pay online" sends a cash or sponsorship pledge to the
// shared SSLCOMMERZ sandbox checkout (#78); the backend marks it received only after it validated the
// payment (#79), never this page. By hand the host can only record money that arrived by cash, bank or
// mobile banking. The form checks live in lib/eventFinance.js.

const CONTRIBUTION_STATUS_STYLES = {
  pledged: 'bg-amber-100 text-amber-800',
  received: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-gray-200 text-gray-600',
}

const inputClass = 'mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-gray-100'
const labelClass = 'block text-sm font-medium text-gray-800'
const primaryButton = 'rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60'
const smallButton = 'rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-60'

function Money({ amount }) {
  return <>{formatTaka(amount)}</>
}

export default function EventFinance({ event, onFinancesChanged }) {
  // Expenses and contributions can change the balances, so bump this to refetch them.
  const [refreshKey, setRefreshKey] = useState(0)
  const readOnly = event.status === 'cancelled'

  return (
    <section aria-labelledby="finance-heading" className="mt-8 space-y-6">
      <div>
        <h2 id="finance-heading" className="text-lg font-semibold text-gray-900">Event finances</h2>
        <p className="mt-1 text-sm text-gray-600">Track expenses, split costs, and record contributions. Pledges count as received only after you confirm them.</p>
      </div>

      {readOnly && (
        <p role="status" className="rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-700">
          This event is cancelled, so new expenses and contributions are closed. Existing records stay visible.
        </p>
      )}

      <ExpensesPanel
        event={event}
        readOnly={readOnly}
        onChanged={() => {
          setRefreshKey((key) => key + 1)
          if (onFinancesChanged) onFinancesChanged()
        }}
      />
      <BalancesPanel event={event} refreshKey={refreshKey} />
      <ContributionsPanel event={event} readOnly={readOnly} onChanged={() => setRefreshKey((key) => key + 1)} />
    </section>
  )
}

// ---------- Expenses ----------

function ExpensesPanel({ event, readOnly, onChanged }) {
  const organizers = event.organizers
  const [expenses, setExpenses] = useState(null)
  const [budget, setBudget] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({
    title: '', category: 'food', amount: '', paidBy: organizers[0] || '', splitType: 'equal', notes: '',
  })
  const [participants, setParticipants] = useState(organizers)
  const [shares, setShares] = useState([{ member: organizers[0] || '', value: '' }])

  useEffect(() => {
    let active = true
    api(`/api/events/${event._id}/expenses`).then(
      ({ data, budget: nextBudget }) => {
        if (!active) return
        setExpenses(data)
        setBudget(nextBudget)
      },
      (loadErr) => active && setLoadError(loadErr.message),
    )
    return () => { active = false }
  }, [event._id])

  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }))
  const activeSplit = SPLIT_TYPES.find((split) => split.value === form.splitType)

  function toggleParticipant(name) {
    setParticipants((current) => (current.includes(name)
      ? current.filter((member) => member !== name)
      : [...current, name]))
  }

  function updateShare(index, field, value) {
    setShares((current) => current.map((share, i) => (i === index ? { ...share, [field]: value } : share)))
  }

  function addShare() {
    if (shares.length >= MAX_SHARE_MEMBERS) return
    setShares((current) => [...current, { member: organizers[0] || '', value: '' }])
  }

  function removeShare(index) {
    setShares((current) => current.filter((_, i) => i !== index))
  }

  async function submit(submitEvent) {
    submitEvent.preventDefault()
    setError('')
    setNotice('')
    let body
    try {
      body = buildExpenseBody(form, { participants, shares })
    } catch (buildError) {
      setError(buildError.message)
      return
    }
    setBusy(true)
    try {
      const { data, message, budget: nextBudget } = await api(`/api/events/${event._id}/expenses`, { method: 'POST', body })
      setExpenses((current) => [...(current || []), data])
      setBudget(nextBudget)
      setNotice(message)
      setForm((current) => ({ ...current, title: '', amount: '', notes: '' }))
      setShares([{ member: organizers[0] || '', value: '' }])
      onChanged()
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6">
      <h3 className="font-semibold text-gray-900">Expenses &amp; budget</h3>

      {budget && (
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <BudgetStat label="Budget" value={budget.budget} />
          <BudgetStat label="Spent" value={budget.spent} />
          <BudgetStat label="Remaining" value={budget.remaining} tone={budget.remaining < 0 ? 'bad' : 'good'} />
          <div className="rounded-lg border border-gray-200 px-3 py-2">
            <dt className="text-xs text-gray-500">Used</dt>
            <dd className="text-lg font-semibold text-gray-900">{budget.usedPercent === null ? '—' : `${budget.usedPercent}%`}</dd>
          </div>
        </dl>
      )}
      {budget && budget.overBudget && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          The event is over budget by <strong>{formatTaka(-budget.remaining)}</strong>.
        </p>
      )}

      {loadError && <p role="alert" className="mt-3 text-sm text-red-700">{loadError}</p>}

      {!readOnly && (
        <form onSubmit={submit} className="mt-5 space-y-4 border-t border-gray-100 pt-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Title
              <input value={form.title} onChange={(e) => update('title', e.target.value)} maxLength={120} disabled={busy} className={inputClass} placeholder="Venue deposit" />
            </label>
            <label className={labelClass}>
              Category
              <select value={form.category} onChange={(e) => update('category', e.target.value)} disabled={busy} className={inputClass}>
                {EXPENSE_CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Amount (BDT)
              <input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => update('amount', e.target.value)} disabled={busy} className={inputClass} placeholder="5000" />
            </label>
            <label className={labelClass}>
              Paid by
              <select value={form.paidBy} onChange={(e) => update('paidBy', e.target.value)} disabled={busy} className={inputClass}>
                {organizers.map((member) => <option key={member} value={member}>{member}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Split
              <select value={form.splitType} onChange={(e) => update('splitType', e.target.value)} disabled={busy} className={inputClass}>
                {SPLIT_TYPES.map((split) => <option key={split.value} value={split.value}>{split.label}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Notes (optional)
              <input value={form.notes} onChange={(e) => update('notes', e.target.value)} maxLength={500} disabled={busy} className={inputClass} />
            </label>
          </div>

          {form.splitType === 'equal' ? (
            <fieldset>
              <legend className="text-sm font-medium text-gray-800">Split between</legend>
              <p className="text-xs text-gray-500">Each chosen organizer pays the same amount.</p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                {organizers.map((member) => (
                  <label key={member} className="flex items-center gap-2 text-sm text-gray-800">
                    <input type="checkbox" checked={participants.includes(member)} onChange={() => toggleParticipant(member)} disabled={busy} />
                    {member}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <fieldset>
              <legend className="text-sm font-medium text-gray-800">
                {form.splitType === 'custom' ? 'Amount each organizer owes' : 'Percentage each organizer pays'}
              </legend>
              <p className="text-xs text-gray-500">{activeSplit && activeSplit.hint}</p>
              <div className="mt-2 space-y-2">
                {shares.map((share, index) => (
                  <div key={index} className="flex flex-wrap items-end gap-2">
                    <label className="text-sm text-gray-700">
                      Member
                      <select value={share.member} onChange={(e) => updateShare(index, 'member', e.target.value)} disabled={busy} className={inputClass}>
                        {organizers.map((member) => <option key={member} value={member}>{member}</option>)}
                      </select>
                    </label>
                    <label className="text-sm text-gray-700">
                      {form.splitType === 'custom' ? 'Amount (BDT)' : 'Percent'}
                      <input type="number" min="0" step="0.01" value={share.value} onChange={(e) => updateShare(index, 'value', e.target.value)} disabled={busy} className={inputClass} />
                    </label>
                    <button type="button" onClick={() => removeShare(index)} disabled={busy || shares.length === 1} className={smallButton}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" onClick={addShare} disabled={busy || shares.length >= MAX_SHARE_MEMBERS} className={`${smallButton} mt-2`}>
                Add member
              </button>
            </fieldset>
          )}

          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Saving…' : 'Add expense'}</button>
        </form>
      )}

      <div className="mt-5">
        {expenses === null && !loadError && <p className="text-sm text-gray-500">Loading expenses…</p>}
        {expenses && expenses.length === 0 && <p className="text-sm text-gray-500">No expenses recorded yet.</p>}
        {expenses && expenses.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {expenses.map((expense) => (
              <li key={expense._id} className="py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium text-gray-900">{expense.title}</p>
                  <p className="font-semibold text-gray-900"><Money amount={expense.amount} /></p>
                </div>
                <p className="text-sm text-gray-600">
                  {EXPENSE_CATEGORY_LABELS[expense.category] || expense.category} · paid by {expense.paidBy} · {SPLIT_TYPE_LABELS[expense.splitType] || expense.splitType} · {formatDhaka(expense.incurredOn, { dateStyle: 'medium' })}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  {expense.shares.map((share) => `${share.member}: ${formatTaka(share.amount)}${share.percent !== undefined ? ` (${share.percent}%)` : ''}`).join(' · ')}
                </p>
                {expense.notes && <p className="mt-1 text-sm text-gray-600">{expense.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function BudgetStat({ label, value, tone }) {
  return (
    <div className="rounded-lg border border-gray-200 px-3 py-2">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className={`text-lg font-semibold ${tone === 'bad' ? 'text-red-700' : tone === 'good' ? 'text-emerald-700' : 'text-gray-900'}`}>
        {formatTaka(value)}
      </dd>
    </div>
  )
}

// ---------- Balances ----------

function BalancesPanel({ event, refreshKey }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api(`/api/events/${event._id}/balances`).then(
      ({ data: balances }) => { if (active) { setData(balances); setError('') } },
      (loadErr) => active && setError(loadErr.message),
    )
    return () => { active = false }
  }, [event._id, refreshKey])

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6">
      <h3 className="font-semibold text-gray-900">Balances &amp; settlements</h3>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="mt-3 text-sm text-gray-500">Loading balances…</p>}
      {data && (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <BudgetStat label="Total spent" value={data.totalSpent} />
            <BudgetStat label="Contributions received" value={data.contributionsReceived} />
            <BudgetStat label="Net cost after contributions" value={data.netCostAfterContributions} />
          </dl>

          {data.balances.length === 0 ? (
            <p className="mt-3 text-sm text-gray-500">No expenses yet, so everyone is even.</p>
          ) : (
            <ul className="mt-4 space-y-1 text-sm">
              {data.balances.map((balance) => (
                <li key={balance.member} className="flex flex-wrap justify-between gap-2">
                  <span className="text-gray-800">{balance.member}</span>
                  <span className={balance.status === 'owes' ? 'text-red-700' : balance.status === 'gets_back' ? 'text-emerald-700' : 'text-gray-600'}>
                    {balance.status === 'owes' ? `owes ${formatTaka(-balance.net)}` : balance.status === 'gets_back' ? `gets back ${formatTaka(balance.net)}` : 'settled'}
                    <span className="text-xs text-gray-500"> (paid {formatTaka(balance.paid)} · share {formatTaka(balance.share)})</span>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {data.settlements.length > 0 && (
            <div className="mt-4">
              <h4 className="text-sm font-medium text-gray-800">To settle everyone</h4>
              <ul className="mt-1 space-y-1 text-sm text-gray-700">
                {data.settlements.map((settlement) => (
                  <li key={`${settlement.from}-${settlement.to}`}>
                    {settlement.from} pays {settlement.to} <strong>{formatTaka(settlement.amount)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---------- Contributions ----------

function ContributionsPanel({ event, readOnly, onChanged }) {
  const [contributions, setContributions] = useState(null)
  const [summary, setSummary] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({
    contributorName: '', contributorType: 'guest', kind: 'cash', amount: '', itemDescription: '', estimatedValue: '', note: '',
  })
  const [action, setAction] = useState(null)
  const [actionForm, setActionForm] = useState({ receivedAmount: '', paymentMethod: 'cash', reason: '', note: '' })
  // "Pay online" for one pledge: { id, state: 'opening' | 'error', message }, shown under that pledge.
  const [paying, setPaying] = useState(null)

  async function reload() {
    const { data, summary: nextSummary } = await api(`/api/events/${event._id}/contributions`)
    setContributions(data)
    setSummary(nextSummary)
  }

  useEffect(() => {
    let active = true
    api(`/api/events/${event._id}/contributions`).then(
      ({ data, summary: nextSummary }) => {
        if (!active) return
        setContributions(data)
        setSummary(nextSummary)
      },
      (loadErr) => active && setLoadError(loadErr.message),
    )
    return () => { active = false }
  }, [event._id])

  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }))

  async function submit(submitEvent) {
    submitEvent.preventDefault()
    setError('')
    setNotice('')
    let body
    try {
      body = buildContributionBody(form)
    } catch (buildError) {
      setError(buildError.message)
      return
    }
    setBusy(true)
    try {
      const { message } = await api(`/api/events/${event._id}/contributions`, { method: 'POST', body })
      setNotice(message)
      setForm((current) => ({ ...current, contributorName: '', amount: '', itemDescription: '', estimatedValue: '', note: '' }))
      await reload()
      onChanged()
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setBusy(false)
    }
  }

  function startReceive(contribution) {
    setError('')
    setNotice('')
    setPaying(null)
    setAction({ id: contribution._id, type: 'receive', contribution })
    setActionForm({
      receivedAmount: contribution.pledgedAmount !== null && contribution.pledgedAmount !== undefined ? String(contribution.pledgedAmount) : '',
      paymentMethod: contribution.kind === 'cash' ? 'cash' : 'bank_transfer',
      reason: '',
      note: '',
    })
  }

  function startCancel(contribution) {
    setError('')
    setNotice('')
    setPaying(null)
    setAction({ id: contribution._id, type: 'cancel', contribution })
    setActionForm({ receivedAmount: '', paymentMethod: 'cash', reason: '', note: '' })
  }

  // The backend charges the pledged amount and returns the sandbox payment page. The result page
  // (/payment/success etc.) brings the host back here afterwards. While the page is being opened
  // (the gateway can take up to 20 seconds) and if it fails, the message shows under that pledge,
  // where the host clicked, not at the top of the panel.
  async function payOnline(contribution) {
    setError('')
    setNotice('')
    setAction(null)
    setPaying({ id: contribution._id, state: 'opening', message: '' })
    setBusy(true)
    try {
      const { data } = await api(`/api/events/${event._id}/contributions/${contribution._id}/checkout`, { method: 'POST' })
      window.location.assign(data.url)
    } catch (payError) {
      setPaying({ id: contribution._id, state: 'error', message: payOnlineErrorText(payError) })
      setBusy(false)
    }
  }

  // Coming back with the browser's Back button can restore this page as it was left, buttons still
  // disabled and "Opening…" still showing. Reset that so the host can try again.
  useEffect(() => {
    const onPageShow = (pageEvent) => {
      if (!pageEvent.persisted) return
      setPaying(null)
      setBusy(false)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  async function confirmAction(actionEvent) {
    actionEvent.preventDefault()
    setError('')
    setNotice('')
    let body
    try {
      body = buildContributionDecision(action.type, action.contribution, actionForm)
    } catch (buildError) {
      setError(buildError.message)
      return
    }
    setBusy(true)
    try {
      const { message } = await api(`/api/events/${event._id}/contributions/${action.id}`, { method: 'PATCH', body })
      setNotice(message)
      setAction(null)
      await reload()
      onChanged()
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy(false)
    }
  }

  const moneyKinds = isMoneyKind(form.kind)

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6">
      <h3 className="font-semibold text-gray-900">Contributions</h3>

      {summary && (
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <BudgetStat label="Pledged, not received" value={summary.money.pledgedNotYetReceived} />
          <BudgetStat label="Received" value={summary.money.received} />
          <div className="rounded-lg border border-gray-200 px-3 py-2">
            <dt className="text-xs text-gray-500">In-kind pledges</dt>
            <dd className="text-lg font-semibold text-gray-900">{summary.inKind.pledgedItems}</dd>
          </div>
          <div className="rounded-lg border border-gray-200 px-3 py-2">
            <dt className="text-xs text-gray-500">In-kind received</dt>
            <dd className="text-lg font-semibold text-gray-900">{summary.inKind.receivedItems}</dd>
          </div>
        </dl>
      )}

      {loadError && <p role="alert" className="mt-3 text-sm text-red-700">{loadError}</p>}

      {!readOnly && (
        <form onSubmit={submit} className="mt-5 space-y-4 border-t border-gray-100 pt-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Contributor name
              <input value={form.contributorName} onChange={(e) => update('contributorName', e.target.value)} maxLength={100} disabled={busy} className={inputClass} />
            </label>
            <label className={labelClass}>
              Contributor type
              <select value={form.contributorType} onChange={(e) => update('contributorType', e.target.value)} disabled={busy} className={inputClass}>
                {CONTRIBUTOR_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Kind
              <select value={form.kind} onChange={(e) => update('kind', e.target.value)} disabled={busy} className={inputClass}>
                {CONTRIBUTION_KINDS.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
              </select>
            </label>
            {moneyKinds ? (
              <label className={labelClass}>
                Pledged amount (BDT)
                <input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => update('amount', e.target.value)} disabled={busy} className={inputClass} placeholder="10000" />
              </label>
            ) : (
              <label className={labelClass}>
                Estimated value (BDT, optional)
                <input type="number" min="0" step="0.01" value={form.estimatedValue} onChange={(e) => update('estimatedValue', e.target.value)} disabled={busy} className={inputClass} />
              </label>
            )}
            {!moneyKinds && (
              <label className={`${labelClass} sm:col-span-2`}>
                Goods or services
                <input value={form.itemDescription} onChange={(e) => update('itemDescription', e.target.value)} maxLength={200} disabled={busy} className={inputClass} placeholder="20 kg rice, a sound system…" />
              </label>
            )}
            <label className={`${labelClass} sm:col-span-2`}>
              Note (optional)
              <input value={form.note} onChange={(e) => update('note', e.target.value)} maxLength={500} disabled={busy} className={inputClass} />
            </label>
          </div>

          {error && !action && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {notice && !action && <p role="status" className="text-sm text-emerald-800">{notice}</p>}
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Saving…' : 'Record pledge'}</button>
        </form>
      )}

      <div className="mt-5">
        {contributions === null && !loadError && <p className="text-sm text-gray-500">Loading contributions…</p>}
        {contributions && contributions.length === 0 && <p className="text-sm text-gray-500">No contributions recorded yet.</p>}
        {contributions && contributions.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {contributions.map((contribution) => {
              const money = isMoneyKind(contribution.kind)
              return (
                <li key={contribution._id} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium text-gray-900">
                      {contribution.contributorName}
                      <span className="ml-2 text-xs font-normal text-gray-500">{CONTRIBUTOR_TYPE_LABELS[contribution.contributorType] || contribution.contributorType}</span>
                    </p>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CONTRIBUTION_STATUS_STYLES[contribution.status] || 'bg-gray-100 text-gray-700'}`}>
                      {contribution.status}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600">
                    {CONTRIBUTION_KIND_LABELS[contribution.kind] || contribution.kind}
                    {money
                      ? ` · pledged ${formatTaka(contribution.pledgedAmount)}${contribution.receivedAmount !== null && contribution.receivedAmount !== undefined ? ` · received ${formatTaka(contribution.receivedAmount)}` : ''}`
                      : ` · ${contribution.itemDescription}${contribution.estimatedValue !== null && contribution.estimatedValue !== undefined ? ` (est. ${formatTaka(contribution.estimatedValue)})` : ''}`}
                    {contribution.paymentMethod && ` · ${PAYMENT_METHOD_LABELS[contribution.paymentMethod] || contribution.paymentMethod}`}
                    {contribution.paymentTranId && ` (payment ${contribution.paymentTranId})`}
                  </p>
                  {contribution.note && <p className="mt-1 text-sm text-gray-600">{contribution.note}</p>}
                  {contribution.cancellationReason && <p className="mt-1 text-sm text-red-700">Cancelled: {contribution.cancellationReason}</p>}

                  {!readOnly && contribution.status === 'pledged' && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {canPayOnline(contribution) && (
                        <button type="button" onClick={() => payOnline(contribution)} disabled={busy} className={primaryButton} title="Pay the pledged amount through the SSLCOMMERZ sandbox (no real money)">
                          {paying && paying.id === contribution._id && paying.state === 'opening' ? 'Opening payment page…' : 'Pay online'}
                        </button>
                      )}
                      <button type="button" onClick={() => startReceive(contribution)} disabled={busy} className={smallButton}>Mark received</button>
                      <button type="button" onClick={() => startCancel(contribution)} disabled={busy} className={smallButton}>Cancel pledge</button>
                    </div>
                  )}

                  {paying && paying.id === contribution._id && paying.state === 'opening' && (
                    <p role="status" className="mt-2 text-sm text-gray-600">
                      Opening the SSLCOMMERZ sandbox payment page for {formatTaka(contribution.pledgedAmount)}. This can take a few seconds.
                    </p>
                  )}
                  {paying && paying.id === contribution._id && paying.state === 'error' && (
                    <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{paying.message}</p>
                  )}

                  {action && action.id === contribution._id && (
                    <form onSubmit={confirmAction} className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
                      {action.type === 'receive' ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {money && (
                            <>
                              <label className={labelClass}>
                                Amount received (BDT)
                                <input type="number" min="0" step="0.01" value={actionForm.receivedAmount} onChange={(e) => setActionForm((current) => ({ ...current, receivedAmount: e.target.value }))} disabled={busy} className={inputClass} />
                              </label>
                              <label className={labelClass}>
                                Payment method
                                <select value={actionForm.paymentMethod} onChange={(e) => setActionForm((current) => ({ ...current, paymentMethod: e.target.value }))} disabled={busy} className={inputClass}>
                                  {PAYMENT_METHODS.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
                                </select>
                              </label>
                            </>
                          )}
                          <label className={`${labelClass} sm:col-span-2`}>
                            Note (optional)
                            <input value={actionForm.note} onChange={(e) => setActionForm((current) => ({ ...current, note: e.target.value }))} maxLength={500} disabled={busy} className={inputClass} />
                          </label>
                        </div>
                      ) : (
                        <label className={labelClass}>
                          Why is the pledge cancelled?
                          <input value={actionForm.reason} onChange={(e) => setActionForm((current) => ({ ...current, reason: e.target.value }))} maxLength={300} disabled={busy} className={inputClass} />
                        </label>
                      )}
                      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
                      <div className="mt-3 flex gap-2">
                        <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Saving…' : action.type === 'receive' ? 'Confirm received' : 'Cancel pledge'}</button>
                        <button type="button" onClick={() => { setAction(null); setError('') }} disabled={busy} className={smallButton}>Close</button>
                      </div>
                    </form>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
