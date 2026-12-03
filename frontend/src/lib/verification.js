// Admin review of vendors and coordinators, and the coordinator's proof (#20).
// Values must match backend/models/CoordinatorCredential.js and controllers/providerAdminController.js.
// Status badges reuse CREDENTIAL_STYLES from lib/providers.js.

export const QUEUE_TYPES = [
  { value: 'all', label: 'All' },
  { value: 'vendor', label: 'Vendors' },
  { value: 'coordinator', label: 'Coordinators' },
]

export const QUEUE_STATUSES = [
  { value: 'pending', label: 'Waiting for review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'Everyone' },
]

export const PROOF_TYPES = [
  { value: 'orphanage_registration', label: 'Orphanage registration', description: 'The registration certificate of the orphanage.' },
  { value: 'organization_letter', label: 'Organization letter', description: 'A signed letter from the organization you do outreach for.' },
]
export const PROOF_TYPE_LABELS = Object.fromEntries(PROOF_TYPES.map((p) => [p.value, p.label]))

// The backend needs 10 to 1000 characters for a rejection reason; it is shown to the person.
export const MIN_REASON_LENGTH = 10
export const MAX_REASON_LENGTH = 1000
