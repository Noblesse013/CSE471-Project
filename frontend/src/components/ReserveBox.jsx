import { useState } from 'react'
import { api } from '../lib/api.js'
import { convertQuantity, formatQuantity, unitLabel, unitTakesDecimals, useFoodUnits } from '../lib/food.js'

// #28 The Reserve button on one suggested post (#27): how much to take, in the post's unit.
// It starts at whichever is smaller: what's left on the post, or what the request still needs.
// onReserved(data) gets { reservation, listing, request } from the API.
export default function ReserveBox({ match, request, onReserved, onStale }) {
  const { units } = useFoodUnits()
  const post = match.listing
  const neededInPostUnit = convertQuantity(request.stillNeeded, request.unit, post.unit)
  const decimals = unitTakesDecimals(post.unit, units)
  const start = Math.min(post.remainingQuantity, neededInPostUnit ?? post.remainingQuantity)
  const [quantity, setQuantity] = useState(String(decimals ? start : Math.floor(start)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const inputId = `reserve-${post._id}`

  async function submit(event) {
    event.preventDefault()
    const amount = Number(quantity)
    if (!Number.isFinite(amount) || amount <= 0) return setError('Enter how much to reserve.')
    if (!decimals && !Number.isInteger(amount)) return setError('Use a whole number for this unit.')
    if (amount > post.remainingQuantity) return setError(`Only ${formatQuantity(post.remainingQuantity, post.unit, units)} left.`)
    setSaving(true)
    setError('')
    try {
      const { data } = await api(`/api/food-listings/${post._id}/reserve`, {
        method: 'POST', body: { requestId: request._id, quantity: amount },
      })
      onReserved(data)
    } catch (reserveError) {
      setError(reserveError.message)
      // Someone else was faster or the post changed: reload the suggestions.
      if (['NOT_ENOUGH_FOOD', 'LISTING_EXPIRED', 'LISTING_CANCELLED', 'NOT_A_MATCH'].includes(reserveError.code)) onStale()
    } finally {
      setSaving(false)
    }
  }

  if (request.stillNeeded <= 0) {
    return <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">You have reserved all you need.</p>
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-2">
      <label htmlFor={inputId} className="block text-xs font-medium text-gray-700">
        Reserve ({unitLabel(post.unit, units)})
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          type="number"
          inputMode="decimal"
          min="0"
          step={decimals ? 'any' : '1'}
          max={post.remainingQuantity}
          value={quantity}
          onChange={(event) => { setQuantity(event.target.value); setError('') }}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="block w-24 rounded-md border border-gray-300 px-2 py-2 text-sm text-gray-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100"
        />
        <button
          type="submit"
          disabled={saving}
          className="flex-1 rounded-md bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {saving ? 'Reserving…' : 'Reserve'}
        </button>
      </div>
      {error && <p id={`${inputId}-error`} role="alert" className="text-sm text-red-600">{error}</p>}
    </form>
  )
}
