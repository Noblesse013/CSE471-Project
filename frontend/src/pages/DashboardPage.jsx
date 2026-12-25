import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { DashboardPage as DashboardLayout, SECONDARY_BUTTON } from '../components/Dashboard.jsx'
import SessionCheckError from '../components/SessionCheckError.jsx'
import { canPostFood, canRequestFood } from '../lib/food.js'
import { ROLE_LABELS } from '../lib/roles.js'
import MyFoodListingsPage from './MyFoodListingsPage.jsx'
import MyFoodRequestsPage from './MyFoodRequestsPage.jsx'

// /dashboard/<role>, where login sends each role that has no dashboard route of its own in App.jsx.
export default function DashboardPage() {
  const { user, loading, checkError, retryCheck } = useAuth()

  if (loading) return null
  // Couldn't reach the server: we don't know if they're logged in, so don't send them to the login page.
  if (checkError) return <SessionCheckError error={checkError} onRetry={retryCheck} />
  if (!user) return <Navigate to="/login" replace />
  // An approved coordinator's dashboard is their food requests (#26). Pending ones see the message below.
  if (canRequestFood(user)) return <MyFoodRequestsPage />
  // A donor's dashboard is their food posts (#24, #28). Hosts have their own dashboard (their events).
  if (canPostFood(user)) return <MyFoodListingsPage />

  return (
    <DashboardLayout
      eyebrow={`${ROLE_LABELS[user.role] || user.role} dashboard`}
      title={`Hello, ${user.name}`}
      actions={user.role === 'coordinator' && <Link to="/coordinator/proof" className={SECONDARY_BUTTON}>Verification documents</Link>}
    >
      {user.status === 'pending' && (
        <p className="alert alert-warn mt-8">
          Your account is <strong>pending verification</strong>. An admin will check your documents soon.
          {user.role === 'coordinator' && ' You can request food once your account is approved.'}
        </p>
      )}
      {user.status === 'rejected' && (
        <p role="alert" className="alert alert-error mt-8">
          Your account wasn&apos;t approved. Please contact an admin.
        </p>
      )}
    </DashboardLayout>
  )
}
