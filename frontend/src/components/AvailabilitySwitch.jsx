import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'

// The collector's own working state (#119): Available / Busy / Off duty. Only available collectors
// can be given new pickups; pickups they already have stay theirs.
const OPTIONS = [
  { value: 'available', label: 'Available', on: 'bg-emerald-700 text-white' },
  { value: 'busy', label: 'Busy', on: 'bg-amber-500 text-white' },
  { value: 'off_duty', label: 'Off duty', on: 'bg-gray-700 text-white' },
]

export default function AvailabilitySwitch() {
  const [availability, setAvailability] = useState(null)
  const [activePickups, setActivePickups] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    api('/api/collectors/me').then(
      ({ data }) => { if (live) { setAvailability(data.collector.availability); setActivePickups(data.activePickups) } },
      (loadError) => { if (live) setError(loadError.message) },
    )
    return () => { live = false }
  }, [])

  async function choose(value) {
    if (value === availability || busy) return
    setBusy(true)
    setError('')
    try {
      const { data } = await api('/api/collectors/me/availability', { method: 'PATCH', body: { availability: value } })
      setAvailability(data.collector.availability)
      setActivePickups(data.activePickups)
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <div role="radiogroup" aria-label="My availability" className="inline-flex rounded-lg border border-gray-200 bg-white p-1 shadow-sm">
        {OPTIONS.map((option) => {
          const selected = availability === option.value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={busy || availability === null}
              onClick={() => choose(option.value)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition disabled:cursor-wait ${
                selected ? option.on : 'text-gray-700 hover:bg-gray-100'
              }`}
            >
              {option.label}
            </button>
          )
        })}
      </div>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {!error && availability && availability !== 'available' && (
        <p className="text-xs text-gray-600">
          You won&apos;t get new pickups.
          {activePickups > 0 && ` You still have ${activePickups} active ${activePickups === 1 ? 'pickup' : 'pickups'}.`}
        </p>
      )}
      {!error && availability === 'available' && <p className="text-xs text-gray-600">Your coordinator can assign you pickups.</p>}
    </div>
  )
}
