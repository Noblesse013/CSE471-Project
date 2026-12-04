import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import SessionCheckError from './SessionCheckError.jsx'

// Wraps pages only one role may open, e.g. <RoleOnly role="admin">. Logged out -> login page.
// Other roles -> their own dashboard. (The backend checks the same rule.)
export default function RoleOnly({ role, children }) {
  const { user, loading, checkError, retryCheck } = useAuth()
  if (loading) return null
  if (checkError) return <SessionCheckError error={checkError} onRetry={retryCheck} />
  if (!user) return <Navigate to="/login" replace />
  if (user.role !== role) return <Navigate to={`/dashboard/${user.role}`} replace />
  return children
}
