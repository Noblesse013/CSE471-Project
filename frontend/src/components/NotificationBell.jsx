import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'

const REFRESH_MS = 60 * 1000

// The bell in the navbar (#20): the logged-in user's in-app notifications, made on the server with
// notify() (backend/utils/notify.js). Checks again every minute and whenever it is opened.
export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState([])
  const [unread, setUnread] = useState(0)
  const [error, setError] = useState('')
  const ref = useRef(null)

  const load = useCallback(() => api('/api/notifications').then(
    ({ data, unreadCount }) => {
      setItems(data)
      setUnread(unreadCount)
      setError('')
    },
    (loadError) => setError(loadError.message),
  ), [])

  useEffect(() => {
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  // Closes on a click outside or on Escape.
  useEffect(() => {
    if (!open) return undefined
    const onClick = (event) => { if (ref.current && !ref.current.contains(event.target)) setOpen(false) }
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function toggle() {
    if (!open) load()
    setOpen(!open)
  }

  async function markAllRead() {
    try {
      const { unreadCount } = await api('/api/notifications/read', { method: 'PUT', body: { all: true } })
      setUnread(unreadCount)
      setItems((current) => current.map((n) => ({ ...n, read: true })))
    } catch (markError) {
      setError(markError.message)
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative rounded-md px-2 py-2 text-gray-700 hover:bg-gray-100"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0m6 0H9" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-[1.1rem] rounded-full bg-red-600 px-1 text-center text-[0.65rem] font-semibold leading-[1.1rem] text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2">
            <h2 className="text-sm font-semibold text-gray-900">Notifications</h2>
            {unread > 0 && (
              <button type="button" onClick={markAllRead} className="text-xs font-medium text-emerald-700 hover:underline">Mark all as read</button>
            )}
          </div>
          {error && <p role="alert" className="px-4 py-3 text-sm text-red-700">{error}</p>}
          {!error && items.length === 0 && <p className="px-4 py-6 text-center text-sm text-gray-500">Nothing yet.</p>}
          {items.length > 0 && (
            <ul className="max-h-80 divide-y divide-gray-100 overflow-y-auto">
              {items.map((n) => (
                <li key={n._id} className={`px-4 py-3 text-sm ${n.read ? 'text-gray-600' : 'bg-emerald-50/60 text-gray-900'}`}>
                  {!n.read && <span className="sr-only">Unread: </span>}
                  <p className="whitespace-pre-line">{n.message}</p>
                  <p className="mt-1 text-xs text-gray-500">{formatDhaka(n.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
