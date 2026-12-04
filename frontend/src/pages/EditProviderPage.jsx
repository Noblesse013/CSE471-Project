import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import PhotoUploader from '../components/PhotoUploader.jsx'
import LoadError from '../components/LoadError.jsx'
import ProviderForm from '../components/ProviderForm.jsx'
import { api } from '../lib/api.js'
import { useMyProvider } from '../lib/myProvider.js'
import { providerFormValues } from '../lib/providers.js'

// The vendor edits their own profile (same form as creating it) and manages photos.
// Saving never changes the approval: only new documents (#19) send it back to review.
export default function EditProviderPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { provider, setProvider, missing, error, reload } = useMyProvider()
  const notice = location.state && location.state.notice

  async function save(body) {
    await api(`/api/providers/${provider._id}`, { method: 'PUT', body })
    navigate('/dashboard/vendor', { replace: true, state: { notice: 'Changes saved.' } })
  }

  const back = <Link to="/dashboard/vendor" className="text-sm text-emerald-700 hover:underline">← Dashboard</Link>

  if (missing) return <Navigate to="/vendor/profile/new" replace />
  if (error) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        {back}
        <div className="mt-4"><LoadError error={error} onRetry={reload} what="your profile" /></div>
      </main>
    )
  }
  if (!provider) return <main className="mx-auto max-w-2xl px-4 py-10 text-gray-500">Loading…</main>

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      {back}
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Edit your profile</h1>
      {notice && <p role="status" className="mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <PhotoUploader
          providerId={provider._id}
          photos={provider.photos}
          onChange={(photos) => setProvider((current) => ({ ...current, photos }))}
        />
      </div>

      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold text-gray-900">Business details</h2>
        <ProviderForm
          // The form starts from the loaded profile; photo changes do not reset what is typed.
          key={provider._id}
          initialValues={providerFormValues(provider)}
          editing
          submitLabel="Save changes"
          savingLabel="Saving…"
          onSubmit={save}
          onCancel={() => navigate('/dashboard/vendor')}
        />
      </div>
    </main>
  )
}
