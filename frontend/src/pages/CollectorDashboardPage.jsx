import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/auth-context.js'
import { NoteBox } from '../components/ContextCard.jsx'
import { DashboardPage, ListPanel, Notice, PanelEmpty, PanelNote } from '../components/Dashboard.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }
const REFRESH_MS = 20000
const NEXT_STEP = {
  assigned: { status: 'collected', label: 'Mark as collected' },
  collected: { status: 'in_transit', label: 'Start delivery' },
  in_transit: { status: 'delivered', label: 'Mark delivered' },
}
const STATUS_CLASSES = {
  assigned: 'bg-blue-100 text-blue-800',
  collected: 'bg-amber-100 text-amber-800',
  in_transit: 'bg-violet-100 text-violet-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-gray-100 text-gray-700',
}

export default function CollectorDashboardPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [pickups, setPickups] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [actionErrors, setActionErrors] = useState({})
  const loadSeq = useRef(0)

  const load = useCallback(() => {
    const mine = ++loadSeq.current
    return api('/api/pickups/assigned').then(
      ({ data }) => {
        if (mine === loadSeq.current) {
          setPickups(data)
          setError('')
        }
      },
      (loadError) => { if (mine === loadSeq.current) setError(loadError.message) },
    )
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      loadSeq.current += 1
    }
  }, [load])

  async function advancePickup(pickup) {
    const next = NEXT_STEP[pickup.status]
    if (!next) return
    setBusyId(pickup._id)
    setNotice('')
    setActionErrors((current) => ({ ...current, [pickup._id]: undefined }))
    try {
      const { message } = await api(`/api/pickups/${pickup._id}/status`, {
        method: 'PATCH',
        body: { status: next.status },
      })
      setNotice(message || 'Pickup status updated.')
      await load()
    } catch (actionError) {
      setActionErrors((current) => ({ ...current, [pickup._id]: actionError.message }))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <DashboardPage
      eyebrow="Collector dashboard"
      title={`Hello, ${user.name || 'collector'}`}
      subtitle="Your pickups scheduled for today. All times are Dhaka time (BST)."
    >
      <Notice>{notice}</Notice>
      {error && <div className="mt-6"><NoteBox tone="red" title="Couldn't load your pickups">{error}</NoteBox></div>}

      <ListPanel title="Today's pickups" shown={pickups ? pickups.length : null}>
        {!pickups && !error && <PanelNote>Loading today&apos;s pickups…</PanelNote>}
        {pickups && pickups.length === 0 && (
          <PanelEmpty title="No pickups scheduled for today">
            Pickups assigned to you for today will appear here.
          </PanelEmpty>
        )}
        {pickups && pickups.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {pickups.map((pickup) => {
              const next = NEXT_STEP[pickup.status]
              return (
                <li key={pickup._id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-gray-900">{pickup.foodName}</h3>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_CLASSES[pickup.status] || 'bg-gray-100 text-gray-700'}`}>
                        {pickup.status.replaceAll('_', ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-gray-700">{formatQuantity(pickup.quantity, pickup.unit, units)}</p>
                    <p className="mt-1 text-sm text-gray-700">
                      <span className="font-medium">Pickup from:</span> {pickup.pickupLocation}
                    </p>
                    <p className="text-sm text-gray-700">
                      <span className="font-medium">Deliver to:</span> {pickup.destination}
                    </p>
                    <p className="mt-1 text-sm text-gray-600">
                      Scheduled {formatDhaka(pickup.scheduledPickupTime, TIME)}
                      {pickup.pickupWindowStart && pickup.pickupWindowEnd && (
                        <> · Pickup window {formatDhaka(pickup.pickupWindowStart, TIME)} – {formatDhaka(pickup.pickupWindowEnd, TIME)}</>
                      )}
                    </p>
                    {actionErrors[pickup._id] && (
                      <p role="alert" className="mt-2 text-sm text-red-700">{actionErrors[pickup._id]}</p>
                    )}
                  </div>
                  {next && (
                    <button
                      type="button"
                      onClick={() => advancePickup(pickup)}
                      disabled={Boolean(busyId)}
                      className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busyId === pickup._id ? 'Updating…' : next.label}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </ListPanel>
    </DashboardPage>
  )
}
