import { useEffect, useRef } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'

// What a page shows when loading its data failed (#21).
// - 401 (the login ran out): asks the server again who is logged in, then sends them to log in.
// - 403: a clear "no access" message, no retry (trying again won't help).
// - anything else: the server's message and a Try again button that calls onRetry().
export default function LoadError({ error, onRetry, what = 'this page' }) {
  if (error.status === 401) return <SessionEnded />
  const forbidden = error.status === 403
  return (
    <div role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
      <p>{forbidden ? `You don't have access to ${what}. ${error.message}` : `Couldn't load ${what}: ${error.message}`}</p>
      {!forbidden && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100"
        >
          Try again
        </button>
      )}
    </div>
  )
}

// The page said "log in first" although we thought they were logged in. Checking the login again
// clears it, so the page guards (and the Navigate below) send them to the login page once.
function SessionEnded() {
  const { user, loading, retryCheck } = useAuth()
  const asked = useRef(false)

  useEffect(() => {
    if (asked.current) return
    asked.current = true
    retryCheck()
  }, [retryCheck])

  if (!loading && !user) return <Navigate to="/login" replace />
  return (
    <p role="status" className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
      {loading ? 'Your login has ended. Checking…' : 'Your login has ended. Please log out and log in again.'}
    </p>
  )
}
