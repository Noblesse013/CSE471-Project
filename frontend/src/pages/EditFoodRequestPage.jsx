import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { NoteBox } from '../components/ContextCard.jsx'
import CoordinatorContext from '../components/CoordinatorContext.jsx'
import FoodRequestForm from '../components/FoodRequestForm.jsx'
import PageHeading from '../components/PageHeading.jsx'
import { api } from '../lib/api.js'

// /food/requests/:id/edit: change a request while it's still waiting for food (#26).
export default function EditFoodRequestPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [request, setRequest] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api(`/api/food-requests/${id}`).then(
      ({ data }) => active && setRequest(data),
      (loadError) => active && setError(loadError.message),
    )
    return () => { active = false }
  }, [id])

  async function save(body) {
    await api(`/api/food-requests/${id}`, { method: 'PATCH', body })
    navigate(`/food/requests/${id}`)
  }

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <NoteBox tone="red" title="Couldn't load this request">{error}</NoteBox>
        <Link to="/dashboard/coordinator" className="mt-4 inline-block text-sm text-emerald-700 hover:underline">← My requests</Link>
      </main>
    )
  }
  if (!request) return <main className="mx-auto max-w-6xl px-4 py-10 text-sm text-gray-500">Loading…</main>

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <PageHeading eyebrow="Surplus food · Food requests" title="Edit request" subtitle="All times are Dhaka time (BST)." />
      <div className="mt-6">
        {request.status === 'pending' ? (
          <FoodRequestForm
            request={request}
            aside={<CoordinatorContext />}
            submitLabel="Save changes"
            savingLabel="Saving…"
            onSubmit={save}
            onCancel={() => navigate(`/food/requests/${id}`)}
          />
        ) : (
          <div className="max-w-xl">
            <NoteBox tone="amber" title="This request can't be edited any more">
              Only requests that are still waiting for food can be changed.
            </NoteBox>
            <Link to={`/food/requests/${id}`} className="mt-4 inline-block text-sm text-emerald-700 hover:underline">← Back to the request</Link>
          </div>
        )}
      </div>
    </main>
  )
}
