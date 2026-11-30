import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import SessionCheckError from '../components/SessionCheckError.jsx'
import { ROLE_LABELS } from '../lib/roles.js'

// Placeholder for /dashboard/<role>, where login sends each role. Each feature replaces its own dashboard.
export default function DashboardPage() {
  const { user, loading, checkError, retryCheck, logout } = useAuth()
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  if (loading) return null
  // Couldn't reach the server: we don't know if they're logged in, so don't send them to the login page.
  if (checkError) return <SessionCheckError error={checkError} onRetry={retryCheck} />
  // While logging out, handleLogout decides where to go (home), not this redirect.
  if (!user) return leaving ? null : <Navigate to="/login" replace />

  async function handleLogout() {
    setLeaving(true)
    setLogoutError('')
    try {
      await logout()
      navigate('/', { replace: true })
    } catch (error) {
      // Still logged in on the server, so stay here and let them try again.
      setLogoutError(`Couldn't log out: ${error.message}`)
      setLeaving(false)
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">{ROLE_LABELS[user.role] || user.role} dashboard</p>
          <h1 className="text-2xl font-semibold text-gray-900">Hello, {user.name}</h1>
        </div>
        <button
          onClick={handleLogout}
          disabled={leaving}
          className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-60"
        >
          {leaving ? 'Logging out…' : 'Log out'}
        </button>
      </div>
      {logoutError && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{logoutError}</p>}
      {user.status === 'pending' && (
        <p className="mt-6 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Your account is <strong>pending verification</strong>. An admin will check your documents soon.
        </p>
      )}
      <p className="mt-6 text-gray-600">This dashboard is coming soon.</p>
    </main>
  )
}
