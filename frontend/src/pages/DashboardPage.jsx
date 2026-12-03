import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import SessionCheckError from '../components/SessionCheckError.jsx'
import { canPostFood, canRequestFood } from '../lib/food.js'
import { ROLE_LABELS } from '../lib/roles.js'

// Placeholder for /dashboard/<role>, where login sends each role. Each feature replaces its own dashboard.
export default function DashboardPage() {
  const { user, loading, checkError, retryCheck } = useAuth()

  if (loading) return null
  // Couldn't reach the server: we don't know if they're logged in, so don't send them to the login page.
  if (checkError) return <SessionCheckError error={checkError} onRetry={retryCheck} />
  if (!user) return <Navigate to="/login" replace />

  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <div>
        <p className="text-sm text-gray-500">{ROLE_LABELS[user.role] || user.role} dashboard</p>
        <h1 className="text-2xl font-semibold text-gray-900">Hello, {user.name}</h1>
      </div>
      {user.status === 'pending' && (
        <p className="mt-6 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Your account is <strong>pending verification</strong>. An admin will check your documents soon.
          {user.role === 'coordinator' && ' You can request food once your account is approved.'}
        </p>
      )}
      {user.status === 'rejected' && (
        <p role="alert" className="mt-6 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          Your account wasn&apos;t approved. Please contact an admin.
        </p>
      )}
      {canPostFood(user) && (
        <Link
          to="/food/new"
          className="mt-6 inline-block rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          Post surplus food
        </Link>
      )}
      {canRequestFood(user) && (
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/food/requests/new"
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            Request food
          </Link>
          <Link
            to="/food/requests"
            className="rounded-md border border-emerald-300 px-4 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-50"
          >
            My requests
          </Link>
        </div>
      )}
      <p className="mt-6 text-gray-600">This dashboard is coming soon.</p>
    </main>
  )
}
