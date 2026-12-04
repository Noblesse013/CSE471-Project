import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import LoadError from '../components/LoadError.jsx'
import ProviderForm from '../components/ProviderForm.jsx'
import { api } from '../lib/api.js'
import { useMyProvider } from '../lib/myProvider.js'
import { providerFormValues } from '../lib/providers.js'

// Shown after a vendor's first login, when they have no profile yet. One profile per account,
// so a vendor who already has one is sent to the edit page.
export default function NewProviderPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { provider, missing, error, reload } = useMyProvider()

  async function create(body) {
    await api('/api/providers', { method: 'POST', body })
    navigate('/vendor/profile/edit', { replace: true, state: { notice: 'Profile created. Now add some photos.' } })
  }

  if (provider) return <Navigate to="/vendor/profile/edit" replace />
  if (error) return <main className="mx-auto max-w-2xl px-4 py-10"><LoadError error={error} onRetry={reload} what="your profile" /></main>
  if (!missing) return <main className="mx-auto max-w-2xl px-4 py-10 text-gray-500">Loading…</main>

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-semibold text-gray-900">Create your business profile</h1>
      <p className="mt-1 text-sm text-gray-600">Hosts see this when they look for vendors. You can change it any time.</p>
      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <ProviderForm
          initialValues={providerFormValues(null, { email: user.email })}
          submitLabel="Create profile"
          savingLabel="Creating…"
          onSubmit={create}
          onCancel={() => navigate('/')}
        />
      </div>
    </main>
  )
}
