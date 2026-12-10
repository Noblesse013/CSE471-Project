import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { ROLE_LABELS } from '../lib/roles.js'
import NotificationBell from './NotificationBell.jsx'

// Vendors are for hosts planning events. Admins check them, and logged-out visitors can browse
// before signing up. Donors, coordinators and vendors don't get the link (the page stays public).
const SEES_VENDORS = ['host', 'admin']

const linkClass = ({ isActive }) => `rounded-md px-2 py-2 text-sm font-medium sm:px-3 ${
  isActive ? 'bg-emerald-50 text-emerald-800' : 'text-gray-700 hover:bg-gray-100'
}`

// The site navbar, on every page. Logged out: Log in / Join. Logged in: dashboard, the pages
// their role may use, their name and Log out (#8, #23).
export default function Navbar() {
  const { user, loading, logout } = useAuth()
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState('')

  async function handleLogout() {
    setLeaving(true)
    setError('')
    try {
      await logout()
      navigate('/', { replace: true })
    } catch (logoutError) {
      setError(`Couldn't log out: ${logoutError.message}`)
    } finally {
      // Always reset, also after a successful log out: the navbar stays on screen, and the next
      // person to log in must get a working "Log out" button, not a stuck "Logging out…".
      setLeaving(false)
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 backdrop-blur">
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-3">
        <Link to="/" className="flex shrink-0 items-baseline gap-2">
          <span className="font-serif text-xl font-bold text-gray-900 sm:text-2xl">Utshob</span>
          <span className="hidden text-sm text-amber-700 sm:inline" lang="bn">উৎসব</span>
        </Link>

        {!loading && (
          <div className="flex items-center gap-1">
            {(!user || SEES_VENDORS.includes(user.role)) && <NavLink to="/vendors" className={linkClass}>Find vendors</NavLink>}
            {user ? (
              <>
                <NavLink to={`/dashboard/${user.role}`} className={linkClass}>Dashboard</NavLink>
                <NavLink to="/settings/telegram" className={linkClass}>Settings</NavLink>
                <NotificationBell />
                <span className="hidden px-2 text-sm text-gray-600 md:inline">
                  {user.name}
                  <span className="ml-1 text-xs text-gray-500">· {ROLE_LABELS[user.role] || user.role}</span>
                </span>
                {user.status === 'pending' && (
                  <span className="hidden rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 lg:inline">
                    Pending approval
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={leaving}
                  className="rounded-md border border-gray-300 px-2 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-60 sm:px-3"
                >
                  {leaving ? 'Logging out…' : 'Log out'}
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login" className={linkClass}>Log in</NavLink>
                <Link to="/register" className="rounded-md bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 sm:px-4">
                  Join
                </Link>
              </>
            )}
          </div>
        )}
      </nav>
      {error && <p role="alert" className="bg-red-50 px-4 py-2 text-center text-sm text-red-700">{error}</p>}
    </header>
  )
}
