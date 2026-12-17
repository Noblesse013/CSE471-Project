import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { MAX_RATE, MIN_RATE, parseRateInput, rateText } from '../lib/exchangeRate.js'
import { rememberExchangeRate, useExchangeRate } from '../lib/useExchangeRate.js'
import { PRIMARY_BUTTON } from './Dashboard.jsx'

const HISTORY_SHOWN = 5

// The admin dashboard's "Exchange rate" box (#77): the USD -> BDT rate used for plan prices, a form
// to change it, and the last few changes. New payments use the new rate; old ones keep theirs.
export default function ExchangeRateBox() {
  const current = useExchangeRate()
  const [input, setInput] = useState('')
  const [fieldError, setFieldError] = useState(null)
  const [message, setMessage] = useState(null) // { tone: 'success' | 'error', text }
  const [saving, setSaving] = useState(false)
  const [history, setHistory] = useState(null)
  const [historyError, setHistoryError] = useState(null)

  useEffect(() => {
    let active = true
    api(`/api/admin/exchange-rate/history?limit=${HISTORY_SHOWN}`).then(
      ({ data }) => active && setHistory(data),
      (error) => active && setHistoryError(error),
    )
    return () => { active = false }
  }, [])

  async function save(event) {
    event.preventDefault()
    setMessage(null)
    const { rate, error } = parseRateInput(input)
    setFieldError(error || null)
    if (error) return
    if (rate === current.rate) {
      setFieldError(`The rate is already ${rate}.`)
      return
    }
    setSaving(true)
    try {
      const { data } = await api('/api/admin/exchange-rate', { method: 'PUT', body: { rate } })
      rememberExchangeRate(data)
      if (data.change) setHistory((rows) => [data.change, ...(rows || [])].slice(0, HISTORY_SHOWN))
      setInput('')
      setMessage({ tone: 'success', text: `Saved. ${rateText(data.rate)}. New payments use this rate; past payments keep theirs.` })
    } catch (saveError) {
      if (saveError.code === 'VALIDATION_ERROR') setFieldError(saveError.message)
      else setMessage({ tone: 'error', text: `Couldn't save the rate: ${saveError.message}` })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-8 rounded-xl border border-gray-200 bg-white p-5 shadow-sm" aria-labelledby="exchange-rate-title">
      <h2 id="exchange-rate-title" className="text-lg font-semibold text-gray-900">Exchange rate</h2>
      <p className="mt-1 text-sm text-gray-500">Plans are priced in USD and paid in BDT at this rate.</p>

      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div>
          {current.error && <p role="alert" className="text-sm text-red-700">Couldn't load the current rate: {current.error.message}</p>}
          {!current.error && current.rate == null && <p className="text-sm text-gray-500">Loading…</p>}
          {current.rate != null && (
            <>
              <p className="text-2xl font-semibold text-gray-900">{rateText(current.rate)}</p>
              <p className="mt-1 text-xs text-gray-500">
                {current.source === 'default'
                  ? 'Default rate: no admin has set one yet.'
                  : `Updated ${formatDhaka(current.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}`}
              </p>
            </>
          )}

          <form onSubmit={save} noValidate className="mt-4">
            <label htmlFor="exchange-rate-input" className="block text-sm font-medium text-gray-700">New rate (BDT per 1 USD)</label>
            <div className="mt-1 flex flex-wrap gap-2">
              <input
                id="exchange-rate-input"
                type="text"
                inputMode="decimal"
                value={input}
                onChange={(e) => { setInput(e.target.value); setFieldError(null) }}
                placeholder="e.g. 122.5"
                aria-invalid={fieldError ? 'true' : undefined}
                aria-describedby="exchange-rate-hint"
                className="w-40 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
              <button type="submit" disabled={saving} className={`${PRIMARY_BUTTON} disabled:opacity-60`}>
                {saving ? 'Saving…' : 'Save rate'}
              </button>
            </div>
            <p id="exchange-rate-hint" className={`mt-1 text-xs ${fieldError ? 'text-red-700' : 'text-gray-500'}`}>
              {fieldError || `Between ${MIN_RATE} and ${MAX_RATE}, up to 4 decimals.`}
            </p>
          </form>
          {message && (
            <p role={message.tone === 'error' ? 'alert' : 'status'} className={`mt-3 rounded-md px-3 py-2 text-sm ${message.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>
              {message.text}
            </p>
          )}
        </div>

        <div>
          <h3 className="text-sm font-semibold text-gray-700">Recent changes</h3>
          {historyError && <p className="mt-2 text-sm text-red-700">Couldn't load the history: {historyError.message}</p>}
          {!history && !historyError && <p className="mt-2 text-sm text-gray-500">Loading…</p>}
          {history && history.length === 0 && <p className="mt-2 text-sm text-gray-500">No changes yet.</p>}
          {history && history.length > 0 && (
            <ul className="mt-2 divide-y divide-gray-100 text-sm">
              {history.map((row) => (
                <li key={row.id} className="py-2">
                  <span className="font-medium text-gray-900">{row.oldRate} → {row.newRate}</span>
                  <span className="block text-xs text-gray-500">
                    {row.admin ? row.admin.name : 'An admin'} · {formatDhaka(row.changedAt, { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
