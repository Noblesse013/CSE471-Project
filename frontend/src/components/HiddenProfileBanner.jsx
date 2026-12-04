import { Link } from 'react-router-dom'

const NEXT_STEP = {
  not_submitted: 'Upload your business documents and submit them for review.',
  pending: 'Your documents are waiting for an admin to review them.',
  rejected: 'Upload corrected documents and submit them again.',
}

// Shown to a vendor on their own profile while hosts can't find it (#21). It goes away as soon as
// the profile loads with an approved status. Rejected (or revoked) vendors also see the admin's reason.
export default function HiddenProfileBanner({ provider }) {
  const credential = (provider && provider.credential) || {}
  const status = credential.status || 'not_submitted'
  if (status === 'approved') return null
  const rejected = status === 'rejected'

  return (
    <div
      role={rejected ? 'alert' : 'status'}
      className={`rounded-md px-4 py-3 text-sm ${rejected ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}
    >
      <p className="font-medium">Your profile is hidden until an admin approves your documents.</p>
      {rejected && credential.rejectionReason && <p className="mt-1">Admin&apos;s reason: “{credential.rejectionReason}”</p>}
      <p className="mt-1">
        {NEXT_STEP[status] || NEXT_STEP.not_submitted}{' '}
        <Link to="/vendor/documents" className="font-medium underline">Business documents</Link>
      </p>
    </div>
  )
}
