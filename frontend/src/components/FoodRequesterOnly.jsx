import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { canRequestFood } from '../lib/food.js'
import SessionCheckError from './SessionCheckError.jsx'

// Wraps the pages only approved coordinators may open (#26). Logged out -> login page.
// Other roles, and coordinators still waiting for approval -> their dashboard, which explains why.
// (The backend checks the same rule.)
export default function FoodRequesterOnly({ children }) {
  const { user, loading, checkError, retryCheck } = useAuth()
  if (loading) return null
  if (checkError) return <SessionCheckError error={checkError} onRetry={retryCheck} />
  if (!user) return <Navigate to="/login" replace />
  if (!canRequestFood(user)) return <Navigate to={`/dashboard/${user.role}`} replace />
  return children
}
