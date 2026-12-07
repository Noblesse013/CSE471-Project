// Must match backend/models/User.js (PUBLIC_ROLES, COORDINATOR_TYPES).
export const SIGNUP_ROLES = [
  { value: 'host', label: 'Event Host', description: 'Plan weddings, birthdays and other events, and invite guests.' },
  { value: 'vendor', label: 'Vendor', description: 'A restaurant, caterer, venue or event planner offering services.' },
  { value: 'donor', label: 'Food Donor', description: 'Share surplus food with people who need it.' },
  { value: 'coordinator', label: 'Coordinator', description: 'Request food for an orphanage or for street outreach.' },
]

export const COORDINATOR_TYPES = [
  { value: 'orphanage', label: 'Orphanage' },
  { value: 'outreach', label: 'Street outreach' },
]

// Vendors and coordinators wait for an admin to check their documents.
export const NEEDS_VERIFICATION = ['vendor', 'coordinator']

export const ROLE_LABELS = { host: 'Event Host', vendor: 'Vendor', donor: 'Food Donor', coordinator: 'Coordinator', collector: 'Food Collector', admin: 'Admin' }

export const MIN_PASSWORD_LENGTH = 8
