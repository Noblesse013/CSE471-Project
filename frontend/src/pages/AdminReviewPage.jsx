import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { API_URL, api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { CATEGORY_LABELS, CREDENTIAL_STYLES, DOCUMENT_TYPE_LABELS, fileSizeLabel, mapUrl } from '../lib/providers.js'
import { COORDINATOR_TYPES } from '../lib/roles.js'
import { MAX_REASON_LENGTH, MIN_REASON_LENGTH, PROOF_TYPE_LABELS } from '../lib/verification.js'

const COORDINATOR_LABELS = Object.fromEntries(COORDINATOR_TYPES.map((t) => [t.value, t.label]))
const when = (date) => (date ? formatDhaka(date, { dateStyle: 'medium', timeStyle: 'short' }) : '—')

// The documents of a vendor (several) or a coordinator (one proof), in one list for the viewer.
function documentsOf(review) {
  if (review.kind === 'coordinator') {
    const { document } = review.credential
    return document ? [{ ...document, _id: 'proof', label: PROOF_TYPE_LABELS[review.credential.proofType] || 'Proof' }] : []
  }
  return review.credential.documents.map((d) => ({ ...d, label: DOCUMENT_TYPE_LABELS[d.type] || d.type }))
}

// Shows one private document inside the page. The file comes from the API with the admin's login
// cookie; there is never a public link.
function DocumentViewer({ doc }) {
  if (!doc) return <p className="rounded-lg bg-gray-50 p-6 text-center text-sm text-gray-600">Choose a document to view it here.</p>
  if (!doc.fileUrl) return <p className="rounded-lg bg-gray-50 p-6 text-center text-sm text-gray-600">This document was sent as a link before file uploads existed, so it can&apos;t be shown. Ask for it again.</p>
  const src = `${API_URL}${doc.fileUrl}`
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-gray-900">{doc.label}: {doc.fileName}</span>
        <a href={src} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:underline">Open in a new tab ↗</a>
      </div>
      {doc.mimeType === 'application/pdf'
        ? <iframe title={`${doc.label} (PDF)`} src={src} className="h-[32rem] w-full rounded-lg border border-gray-200 bg-white" />
        : <img src={src} alt={doc.label} className="max-h-[32rem] w-full rounded-lg border border-gray-200 bg-white object-contain" />}
    </div>
  )
}

// /admin/review/:id (#20): one vendor or coordinator. Profile, documents, earlier decisions, and
// Approve / Reject (a reason is required and is shown to the person).
export default function AdminReviewPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [review, setReview] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [selected, setSelected] = useState(null)
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  const [confirming, setConfirming] = useState(null) // 'approve' | 'reject'
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    let active = true
    api(`/api/admin/credentials/${id}`).then(
      ({ data }) => {
        if (!active) return
        setReview(data)
        setSelected(documentsOf(data)[0] || null)
      },
      (error) => active && setLoadError(error),
    )
    return () => { active = false }
  }, [id])

  function askReject(event) {
    event.preventDefault()
    const text = reason.trim()
    if (text.length < MIN_REASON_LENGTH) {
      setReasonError(`Write a reason of at least ${MIN_REASON_LENGTH} characters. The person will see it.`)
      return
    }
    setReasonError('')
    setConfirming('reject')
  }

  async function decide() {
    const decision = confirming
    setBusy(true)
    setActionError('')
    try {
      const body = decision === 'approve' ? { note: note.trim() } : { reason: reason.trim() }
      await api(`/api/admin/credentials/${id}/${decision}`, { method: 'POST', body })
      const name = review.kind === 'vendor' ? review.provider.name : review.user.name
      navigate('/dashboard/admin', { state: { notice: `${name} was ${decision === 'approve' ? 'approved' : 'rejected'} and has been notified.` } })
    } catch (error) {
      // e.g. CREDENTIAL_NOT_PENDING (another admin decided first) or SELF_REVIEW.
      setActionError(error.message)
      setConfirming(null)
      setBusy(false)
    }
  }

  const back = <Link to="/dashboard/admin" className="text-sm text-emerald-700 hover:underline">← Verification queue</Link>

  if (loadError) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10">
        {back}
        <p role="alert" className="mt-4 text-red-700">{loadError.message}</p>
      </main>
    )
  }
  if (!review) return <main className="mx-auto max-w-5xl px-4 py-10 text-gray-500">Loading…</main>

  const { kind, user, credential, history } = review
  const badge = CREDENTIAL_STYLES[credential.status] || CREDENTIAL_STYLES.not_submitted
  const documents = documentsOf(review)
  const name = kind === 'vendor' ? review.provider.name : user ? user.name : 'Deleted account'
  const pending = credential.status === 'pending'

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      {back}
      <header className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{name}</h1>
          <p className="text-sm text-gray-600">
            {kind === 'vendor'
              ? `Vendor · ${CATEGORY_LABELS[review.provider.category] || review.provider.category}`
              : `Coordinator · ${COORDINATOR_LABELS[user && user.coordinatorType] || ''}`}
            {' · '}submitted {when(credential.submittedAt)}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}>{badge.label}</span>
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-gray-900">Documents</h2>
            {documents.length === 0 ? (
              <p className="mt-2 text-sm text-gray-600">No documents uploaded.</p>
            ) : (
              <>
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Documents">
                  {documents.map((doc) => (
                    <li key={doc._id}>
                      <button
                        type="button"
                        aria-pressed={selected && selected._id === doc._id}
                        onClick={() => setSelected(doc)}
                        className={`rounded-md border px-3 py-1.5 text-left text-sm ${
                          selected && selected._id === doc._id ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-gray-300 text-gray-800 hover:bg-gray-50'
                        }`}
                      >
                        <span className="block font-medium">{doc.label}</span>
                        <span className="text-xs text-gray-500">
                          {when(doc.uploadedAt)}{doc.bytes > 0 && ` · ${fileSizeLabel(doc.bytes)}`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {kind === 'vendor' && credential.missingDocuments.length > 0 && (
                  <p className="mt-3 text-sm text-amber-800">
                    Missing: {credential.missingDocuments.map((t) => DOCUMENT_TYPE_LABELS[t] || t).join(', ')}
                  </p>
                )}
                <div className="mt-4"><DocumentViewer doc={selected} /></div>
              </>
            )}
          </section>

          {pending ? (
            <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-gray-900">Decision</h2>
              {actionError && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>}
              <div className="mt-4 grid gap-6 md:grid-cols-2">
                <div>
                  <label htmlFor="note" className="block text-sm font-medium text-gray-800">Note (optional)</label>
                  <textarea
                    id="note" rows={3} maxLength={MAX_REASON_LENGTH} value={note} onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. All documents checked."
                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                  />
                  <button
                    type="button" onClick={() => setConfirming('approve')}
                    className="mt-3 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
                  >
                    Approve
                  </button>
                </div>
                <form onSubmit={askReject} noValidate>
                  <label htmlFor="reason" className="block text-sm font-medium text-gray-800">Reason for rejecting (required)</label>
                  <textarea
                    id="reason" rows={3} maxLength={MAX_REASON_LENGTH} value={reason}
                    onChange={(e) => { setReason(e.target.value); setReasonError('') }}
                    aria-invalid={Boolean(reasonError)}
                    aria-describedby={reasonError ? 'reason-error' : 'reason-hint'}
                    placeholder="e.g. The trade license is expired. Please upload the renewed one."
                    className={`mt-1 block w-full rounded-md border px-3 py-2 text-gray-900 shadow-sm focus:outline-none focus:ring-2 ${
                      reasonError ? 'border-red-500 focus:ring-red-200' : 'border-gray-300 focus:border-emerald-600 focus:ring-emerald-100'
                    }`}
                  />
                  {reasonError
                    ? <p id="reason-error" className="mt-1 text-sm text-red-600">{reasonError}</p>
                    : <p id="reason-hint" className="mt-1 text-xs text-gray-500">Shown to the person. {reason.trim().length}/{MAX_REASON_LENGTH}</p>}
                  <button type="submit" className="mt-3 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">
                    Reject
                  </button>
                </form>
              </div>
            </section>
          ) : (
            <p className="rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-700">
              Only pending accounts can be decided. This one is {badge.label.toLowerCase()}
              {credential.status === 'rejected' && credential.rejectionReason && <> (reason: “{credential.rejectionReason}”)</>}.
            </p>
          )}
        </div>

        <aside className="space-y-6">
          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-gray-900">Profile</h2>
            <dl className="mt-3 space-y-2 text-sm">
              {user && <div><dt className="text-gray-500">Account</dt><dd className="text-gray-900">{user.name} · {user.email}</dd></div>}
              {user && <div><dt className="text-gray-500">Joined</dt><dd className="text-gray-900">{when(user.createdAt)}</dd></div>}
              {kind === 'vendor' && (
                <>
                  <div><dt className="text-gray-500">Business contact</dt><dd className="text-gray-900">{review.provider.email}{review.provider.phone && ` · ${review.provider.phone}`}</dd></div>
                  <div>
                    <dt className="text-gray-500">Location</dt>
                    <dd className="text-gray-900">
                      {review.provider.location.address || 'Not set'}
                      {review.provider.location.lat !== null && review.provider.location.lon !== null && (
                        <> · <a href={mapUrl(review.provider.location)} target="_blank" rel="noreferrer" className="text-emerald-700 hover:underline">map ↗</a></>
                      )}
                    </dd>
                  </div>
                  {review.provider.description && <div><dt className="text-gray-500">About</dt><dd className="whitespace-pre-line text-gray-900">{review.provider.description}</dd></div>}
                </>
              )}
            </dl>
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-gray-900">Earlier decisions</h2>
            {history.length === 0 ? (
              <p className="mt-2 text-sm text-gray-600">None yet.</p>
            ) : (
              <ol className="mt-3 space-y-3 text-sm">
                {history.map((h) => (
                  <li key={h._id}>
                    <span className={h.decision === 'approved' ? 'font-medium text-emerald-800' : 'font-medium text-red-700'}>
                      {h.decision === 'approved' ? 'Approved' : 'Rejected'}
                    </span>
                    {' '}by {h.admin ? h.admin.name : 'a deleted admin'} · {when(h.decidedAt)}
                    {h.reason && <p className="text-gray-600">“{h.reason}”</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming === 'approve' ? `Approve ${name}?` : `Reject ${name}?`}
        confirmLabel={confirming === 'approve' ? 'Approve' : 'Reject'}
        cancelLabel="Cancel"
        danger={confirming === 'reject'}
        busy={busy}
        onConfirm={decide}
        onCancel={() => setConfirming(null)}
      >
        {confirming === 'approve'
          ? <p>{kind === 'vendor' ? 'Hosts will be able to see and book this vendor.' : 'This coordinator will be able to request food.'} They get a notification.</p>
          : <p>They get a notification with your reason and can upload new documents.</p>}
      </ConfirmDialog>
    </main>
  )
}
