import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { canPostFood } from '../lib/food.js'
import SessionCheckError from './SessionCheckError.jsx'

// Wraps the pages only food donors and event hosts may open. Logged out -> login page.
// Other roles -> their own dashboard. (The backend checks the same rule.)
export default function FoodPosterOnly({ children }) {
  const { user, loading, checkError, retryCheck } = useAuth()
  if (loading) return null
  if (checkError) return <SessionCheckError error={checkError} onRetry={retryCheck} />
  if (!user) return <Navigate to="/login" replace />
  if (!canPostFood(user)) return <Navigate to={`/dashboard/${user.role}`} replace />
  return children
}
