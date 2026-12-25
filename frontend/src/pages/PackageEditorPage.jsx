import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import LoadError from '../components/LoadError.jsx'
import PackageForm from '../components/PackageForm.jsx'
import { api } from '../lib/api.js'
import { useMyProvider } from '../lib/myProvider.js'
import { packageFormValues } from '../lib/providers.js'
import { PageLoading } from '../components/Motion.jsx'

// /vendor/packages/new and /vendor/packages/:packageId/edit: create or edit one of the vendor's packages (#17).
export default function PackageEditorPage() {
  const { packageId } = useParams()
  const navigate = useNavigate()
  const { provider, missing, error, reload } = useMyProvider()
  const editing = Boolean(packageId)
  const done = (notice) => navigate('/vendor/packages', { replace: true, state: { notice } })

  async function save(body) {
    const base = `/api/providers/${provider._id}/packages`
    if (editing) {
      await api(`${base}/${packageId}`, { method: 'PUT', body })
      done('Package saved.')
    } else {
      await api(base, { method: 'POST', body })
      done('Package created.')
    }
  }

  const back = <Link to="/vendor/packages" className="link text-sm">← My packages</Link>
  const page = (content) => <main className="page-form">{back}{content}</main>

  if (missing) return <Navigate to="/vendor/profile/new" replace />
  if (error) return page(<div className="mt-4"><LoadError error={error} onRetry={reload} what="your profile" /></div>)
  if (!provider) return <PageLoading width="page-form" />

  const pkg = editing ? provider.packages.find((p) => p._id === packageId) : null
  if (editing && !pkg) return page(<p role="alert" className="mt-4 text-red-700">Package not found.</p>)

  return page(
    <>
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">{editing ? `Edit ${pkg.name}` : 'New package'}</h1>
      {editing && !pkg.isActive && (
        <p className="mt-4 rounded-md bg-gray-100 px-4 py-3 text-sm text-gray-700">This package is inactive, so hosts don&apos;t see it. Switch it on in My packages.</p>
      )}
      <div className="card mt-6 p-6">
        <PackageForm
          key={packageId || 'new'}
          initialValues={packageFormValues(pkg)}
          capacity={provider.capacity.maxGuests}
          editing={editing}
          submitLabel={editing ? 'Save changes' : 'Create package'}
          savingLabel="Saving…"
          onSubmit={save}
          onCancel={() => navigate('/vendor/packages')}
        />
      </div>
    </>,
  )
}
