import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { canPostFood, canRequestFood } from '../lib/food.js'
import SessionCheckError from './SessionCheckError.jsx'

// Wraps the food history page (#99, Round 5). Donors and hosts see their own food, approved
// coordinators what their organization received, and admins everything. The backend enforces the
// same rule, so nobody can widen their scope from the page.
export default function HistoryOnly({ children }) {
  const { user, loading, checkError, retryCheck } = useAuth()
  if (loading) return null
  if (checkError) return <SessionCheckError error={checkError} onRetry={retryCheck} />
  if (!user) return <Navigate to="/login" replace />
  if (!(canPostFood(user) || canRequestFood(user) || user.role === 'admin')) {
    return <Navigate to={`/dashboard/${user.role}`} replace />
  }
  return children
}
