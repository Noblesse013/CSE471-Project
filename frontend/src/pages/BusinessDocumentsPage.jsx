import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import DocumentUploadBox from '../components/DocumentUploadBox.jsx'
import LoadError from '../components/LoadError.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { useMyProvider } from '../lib/myProvider.js'
import { CREDENTIAL_STYLES, DOCUMENT_TYPE_LABELS, REQUIRED_DOCUMENTS } from '../lib/providers.js'

// /vendor/documents (#19): the vendor uploads their business papers so an admin can check them,
// sees the review status, and submits for review once every required document is there.
// The files are private: only this vendor and admins can open them.
export default function BusinessDocumentsPage() {
  const { provider, setProvider, missing, error, reload } = useMyProvider()
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState(null) // { kind: 'error' | 'success', text }

  const setCredential = (credential) => setProvider((current) => ({ ...current, credential }))

  async function submit() {
    setSubmitting(true)
    setMessage(null)
    try {
      const { data, message: text } = await api(`/api/providers/${provider._id}/documents/submit`, { method: 'POST' })
      setCredential(data)
      setMessage({ kind: 'success', text })
    } catch (submitError) {
      setMessage({ kind: 'error', text: submitError.message })
    } finally {
      setSubmitting(false)
    }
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

  const { credential } = provider
  const status = CREDENTIAL_STYLES[credential.status] || CREDENTIAL_STYLES.not_submitted
  const byType = (type) => credential.documents.find((d) => d.type === type)
  const otherDocuments = credential.documents.filter((d) => !REQUIRED_DOCUMENTS.some((r) => r.type === d.type))
  const canSubmit = credential.missingDocuments.length === 0 && ['not_submitted', 'rejected'].includes(credential.status)

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      {back}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Business documents</h1>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${status.className}`}>{status.label}</span>
      </div>
      <p className="mt-1 text-sm text-gray-600">
        An admin checks these to confirm you are a real business. Only you and our admins can open them.
      </p>

      {credential.status === 'not_submitted' && (
        <p className="mt-4 rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-700">Upload all three documents, then press <strong>Submit for review</strong>.</p>
      )}
      {credential.status === 'pending' && (
        <p className="mt-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Submitted{credential.submittedAt && ` on ${formatDhaka(credential.submittedAt, { dateStyle: 'medium', timeStyle: 'short' })}`}. An admin is checking your documents.
        </p>
      )}
      {credential.status === 'approved' && (
        <p className="mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Your documents are approved. Changing one sends them back to review.
        </p>
      )}
      {credential.status === 'rejected' && (
        <div role="alert" className="mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          <p className="font-medium">Your documents were not approved.</p>
          {credential.rejectionReason && <p className="mt-1">Reason from the admin: {credential.rejectionReason}</p>}
          <p className="mt-1">Replace the documents that need fixing, then submit them again.</p>
        </div>
      )}

      <ul className="mt-6 space-y-4">
        {REQUIRED_DOCUMENTS.map((required) => (
          <DocumentUploadBox
            key={required.type}
            providerId={provider._id}
            docType={required.type}
            label={required.label}
            description={required.description}
            document={byType(required.type)}
            approved={credential.status === 'approved'}
            onUploaded={setCredential}
          />
        ))}
      </ul>

      {otherDocuments.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-medium text-gray-800">Other documents</h2>
          <ul className="mt-2 space-y-4">
            {otherDocuments.map((doc) => (
              <DocumentUploadBox
                key={doc._id}
                providerId={provider._id}
                docType={doc.type}
                label={DOCUMENT_TYPE_LABELS[doc.type] || doc.type}
                document={doc}
                approved={credential.status === 'approved'}
                onUploaded={setCredential}
              />
            ))}
          </ul>
        </section>
      )}

      {message && (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={`mt-6 rounded-md px-4 py-3 text-sm ${message.kind === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}
        >
          {message.text}
        </p>
      )}

      {['not_submitted', 'rejected'].includes(credential.status) && (
        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          {!canSubmit && (
            <p className="text-sm text-gray-600">
              Still needed: {credential.missingDocuments.map((type) => DOCUMENT_TYPE_LABELS[type] || type).join(', ')}
            </p>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit || submitting}
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Submitting…' : 'Submit for review'}
          </button>
        </div>
      )}
    </main>
  )
}
