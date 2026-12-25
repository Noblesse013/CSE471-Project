import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { NoteBox } from '../components/ContextCard.jsx'
import FoodListingForm from '../components/FoodListingForm.jsx'
import { api } from '../lib/api.js'
import { PageLoading } from '../components/Motion.jsx'

// /food/:id/edit: change a food post while nobody has reserved any of it (#24).
// The server checks again (only the donor, only if unreserved, open and not expired).
export default function EditFoodListingPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [listing, setListing] = useState(null)
  const [error, setError] = useState('')
  // A donor's posts are on their dashboard; a host's are at /food/mine.
  const backTo = user.role === 'donor' ? '/dashboard/donor' : '/food/mine'
  const back = <Link to={backTo} className="link text-sm">← My food posts</Link>

  useEffect(() => {
    let active = true
    api(`/api/food-listings/${id}`).then(
      ({ data }) => active && setListing(data),
      (loadError) => active && setError(loadError.message),
    )
    return () => { active = false }
  }, [id])

  async function save(body) {
    await api(`/api/food-listings/${id}`, { method: 'PATCH', body })
    navigate(backTo)
  }

  if (error) {
    return (
      <main className="page-form">
        <NoteBox tone="red" title="Couldn't load this food post">{error}</NoteBox>
        <div className="mt-4">{back}</div>
      </main>
    )
  }
  if (!listing) return <PageLoading width="page-form" />

  const canEdit = String(listing.donor) === String(user._id) && listing.status === 'open' && listing.reservedQuantity === 0

  return (
    <main className="page-form">
      {back}
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Edit food post</h1>
      <p className="mt-1 text-sm text-gray-600">All times are Dhaka time (BST).</p>
      {canEdit ? (
        <div className="card mt-6 p-6">
          <FoodListingForm
            listing={listing}
            submitLabel="Save changes"
            savingLabel="Saving…"
            onSubmit={save}
            onCancel={() => navigate(backTo)}
          />
        </div>
      ) : (
        <div className="mt-6">
          <NoteBox tone="amber" title="This food post can't be edited">
            {listing.reservedQuantity > 0
              ? 'A coordinator has already reserved some of this food.'
              : 'Only open posts can be changed. This one is cancelled or its pickup time is over.'}
          </NoteBox>
        </div>
      )}
    </main>
  )
}
