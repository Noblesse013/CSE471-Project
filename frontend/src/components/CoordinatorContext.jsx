import { useAuth } from '../auth/auth-context.js'
import { COORDINATOR_TYPES } from '../lib/roles.js'
import ContextCard, { NoteBox } from './ContextCard.jsx'

// The right-hand card on the request form: who is asking, and who can see it.
export default function CoordinatorContext() {
  const { user } = useAuth()
  const type = COORDINATOR_TYPES.find((item) => item.value === user.coordinatorType)
  return (
    <ContextCard
      title="Request context"
      rows={[
        { label: 'Requested by', value: user.name, detail: type ? type.label : 'Coordinator' },
        { label: 'Account', value: 'Approved coordinator' },
      ]}
    >
      <NoteBox title="Only you see this request">
        Other coordinators can&apos;t see your requests or your address.
      </NoteBox>
    </ContextCard>
  )
}
