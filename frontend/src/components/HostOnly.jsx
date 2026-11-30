import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import SessionCheckError from './SessionCheckError.jsx'

// Wraps pages only Event Hosts may open. Logged out -> login page. Other roles -> their own dashboard.
// (The general access-control part of #8 may replace this with a shared route guard.)
export default function HostOnly({ children }) {
  const { user, loading, checkError, retryCheck } = useAuth()
  if (loading) return null
  if (checkError) return <SessionCheckError error={checkError} onRetry={retryCheck} />
  if (!user) return <Navigate to="/login" replace />
  if (user.role !== 'host') return <Navigate to={`/dashboard/${user.role}`} replace />
  return children
}
