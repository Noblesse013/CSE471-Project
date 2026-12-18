import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { DashboardPage, SECONDARY_BUTTON } from '../components/Dashboard.jsx'
import FoodOutcomeCard from '../components/FoodOutcomeCard.jsx'
import { canRequestFood, useFoodUnits } from '../lib/food.js'

// /history/:pickupId (#99): one delivered food's outcome, opened from History. Donors, hosts and
// admins can't open the pickup page, so this is where they see the full outcome and, once the
// orphanage has confirmed, ask for a correction. The server decides who may see it (a stranger gets
// "not found") and which buttons the card offers.
export default function FoodOutcomePage() {
  const { pickupId } = useParams()
  const { user } = useAuth()
  const { units } = useFoodUnits()

  const actions = (
    <div className="flex flex-wrap gap-3">
      <Link to="/history" className={SECONDARY_BUTTON}>← Back to History</Link>
      {canRequestFood(user) && (
        <Link to={`/pickups/${encodeURIComponent(pickupId)}`} className={SECONDARY_BUTTON}>Open the pickup</Link>
      )}
    </div>
  )

  return (
    <DashboardPage
      eyebrow="History"
      title="Delivered food"
      subtitle="What happened to this food after it was delivered."
      actions={actions}
    >
      <div className="mt-8">
        <FoodOutcomeCard pickupId={pickupId} units={units} showFood />
      </div>
    </DashboardPage>
  )
}
