import { useAuth } from '../auth/auth-context.js'
import { DashboardPage, ListPanel, PanelEmpty } from '../components/Dashboard.jsx'

// The collector's dashboard (#82). It is a placeholder until pickups arrive in #83; the point for
// now is that a collector who completes setup lands somewhere that says who they are.
export default function CollectorDashboardPage() {
  const { user } = useAuth()

  return (
    <DashboardPage
      eyebrow="Collector dashboard"
      title={`Hello, ${user.name}`}
      subtitle="Pickups assigned to you will appear here."
    >
      <ListPanel title="Assigned pickups" shown={0}>
        <PanelEmpty title="No pickups yet">
          Your coordinator will assign pickups to you. When they do, you will see the pickup details,
          the address, and the time here.
        </PanelEmpty>
      </ListPanel>
    </DashboardPage>
  )
}
