import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { ROLE_LABELS } from '../lib/roles.js'

// Placeholder for /dashboard/<role>, where login sends each role. Each feature replaces its own dashboard.
export default function DashboardPage() {
  const { user, loading, logout } = useAuth()
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)

  if (loading) return null
  if (!user) return <Navigate to="/login" replace />

  async function handleLogout() {
    setLeaving(true)
    await logout()
    navigate('/', { replace: true })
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
      {user.status === 'pending' && (
        <p className="mt-6 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Your account is <strong>pending verification</strong>. An admin will check your documents soon.
        </p>
      )}
      <p className="mt-6 text-gray-600">This dashboard is coming soon.</p>
    </main>
  )
}
