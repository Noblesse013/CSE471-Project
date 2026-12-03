import { useNavigate } from 'react-router-dom'
import CoordinatorContext from '../components/CoordinatorContext.jsx'
import FoodRequestForm from '../components/FoodRequestForm.jsx'
import PageHeading from '../components/PageHeading.jsx'
import { api } from '../lib/api.js'

// /food/requests/new: an approved coordinator asks for food (#26).
export default function NewFoodRequestPage() {
  const navigate = useNavigate()

  async function create(body) {
    const { data } = await api('/api/food-requests', { method: 'POST', body })
    navigate(`/food/requests/${data._id}`, { state: { justCreated: true } })
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <PageHeading
        eyebrow="Surplus food · Food requests"
        title="Request food"
        subtitle="Tell donors what you need, where, and by when. All times are Dhaka time (BST)."
      />
      <div className="mt-6">
        <FoodRequestForm
          aside={<CoordinatorContext />}
          submitLabel="Submit request"
          savingLabel="Submitting…"
          onSubmit={create}
          onCancel={() => navigate('/dashboard/coordinator')}
        />
      </div>
    </main>
  )
}
