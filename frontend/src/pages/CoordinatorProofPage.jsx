import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { API_URL, api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { CREDENTIAL_STYLES, DOCUMENT_FILE_TYPES, MAX_DOCUMENT_BYTES, fileSizeLabel } from '../lib/providers.js'
import { PROOF_TYPES, PROOF_TYPE_LABELS } from '../lib/verification.js'

// What each status means for the coordinator.
const STATUS_TEXT = {
  not_submitted: 'Upload your proof so an admin can verify you. You can request food once you are approved.',
  pending: 'An admin is checking your proof. You will get a notification when they decide.',
  approved: 'You are verified and can request food.',
  rejected: 'Your proof was not accepted. Read the reason below and upload a new document.',
}

// /coordinator/proof (#20): the coordinator uploads ONE proof (orphanage registration or an
// organization letter) and sees their verification status. Only they and admins can open the file.
export default function CoordinatorProofPage() {
  const [credential, setCredential] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [proofType, setProofType] = useState('')
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    let active = true
    api('/api/coordinator/credential').then(
      ({ data }) => {
        if (!active) return
        setCredential(data)
        setProofType(data.proofType || '')
      },
      (loadFailure) => active && setLoadError(loadFailure),
    )
    return () => { active = false }
  }, [])

  function choose(event) {
    const chosen = event.target.files && event.target.files[0]
    event.target.value = '' // choosing the same file again still triggers a change
    setError('')
    setFile(null)
    if (!chosen) return
    if (!DOCUMENT_FILE_TYPES.includes(chosen.type)) setError('Only PDF, JPG or PNG files.')
    else if (chosen.size > MAX_DOCUMENT_BYTES) setError(`This file is ${fileSizeLabel(chosen.size)}. The limit is 4 MB.`)
    else setFile(chosen)
  }

  async function upload(event) {
    event.preventDefault()
    setNotice('')
    if (!proofType) return setError('Choose what kind of proof this is.')
    if (!file) return setError('Choose a file to upload.')
    setUploading(true)
    setError('')
    const form = new FormData()
    form.append('proofType', proofType)
    form.append('file', file)
    try {
      const { data, message } = await api('/api/coordinator/credential', { method: 'POST', body: form })
      setCredential(data)
      setFile(null)
      setNotice(message)
    } catch (uploadError) {
      setError(uploadError.message)
    } finally {
      setUploading(false)
    }
  }

  const back = <Link to="/dashboard/coordinator" className="text-sm text-emerald-700 hover:underline">← Dashboard</Link>

  if (loadError) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        {back}
        <p role="alert" className="mt-4 text-red-700">{loadError.message}</p>
      </main>
    )
  }
  if (!credential) return <main className="mx-auto max-w-2xl px-4 py-10 text-gray-500">Loading…</main>

  const badge = CREDENTIAL_STYLES[credential.status] || CREDENTIAL_STYLES.not_submitted
  const { document } = credential

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      {back}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">Verification</h1>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}>{badge.label}</span>
      </div>
      <p className="mt-1 text-sm text-gray-600">{STATUS_TEXT[credential.status]}</p>

      {credential.status === 'rejected' && credential.rejectionReason && (
        <p role="alert" className="mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          <strong>Reason:</strong> {credential.rejectionReason}
        </p>
      )}
      {notice && <p role="status" className="mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {document && (
        <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-gray-900">Your proof</h2>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-gray-50 px-3 py-2 text-sm">
            <span className="min-w-0 text-gray-800">
              <span className="block truncate font-medium">{PROOF_TYPE_LABELS[credential.proofType]}: {document.fileName}</span>
              <span className="text-gray-500">
                Uploaded {formatDhaka(document.uploadedAt, { dateStyle: 'medium', timeStyle: 'short' })} · {fileSizeLabel(document.bytes)}
              </span>
            </span>
            <a href={`${API_URL}${document.fileUrl}`} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 hover:underline">View</a>
          </div>
        </section>
      )}

      <form onSubmit={upload} noValidate className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <fieldset disabled={uploading} className="space-y-4">
          <legend className="font-semibold text-gray-900">{document ? 'Upload a new proof' : 'Upload your proof'}</legend>
          {document && credential.status === 'approved' && (
            <p className="text-sm text-amber-800">You are already verified. A new proof sends you back to review until an admin checks it.</p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {PROOF_TYPES.map((type) => (
              <label
                key={type.value}
                className={`flex cursor-pointer gap-3 rounded-md border p-3 text-sm ${proofType === type.value ? 'border-emerald-600 bg-emerald-50' : 'border-gray-300'}`}
              >
                <input type="radio" name="proofType" value={type.value} checked={proofType === type.value} onChange={(e) => { setProofType(e.target.value); setError('') }} className="mt-1" />
                <span>
                  <span className="block font-medium text-gray-900">{type.label}</span>
                  <span className="text-gray-600">{type.description}</span>
                </span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input id="proof-file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={choose} className="sr-only" />
            <label htmlFor="proof-file" className={`cursor-pointer rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
              {file ? 'Choose another file' : 'Choose file'}
            </label>
            {file && <span className="min-w-0 truncate text-sm text-gray-700">{file.name} ({fileSizeLabel(file.size)})</span>}
          </div>
          <p className="text-xs text-gray-500">PDF, JPG or PNG, at most 4 MB. Only you and our admins can open it.</p>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

          <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
            {uploading ? 'Uploading…' : 'Upload and send for review'}
          </button>
        </fieldset>
      </form>
    </main>
  )
}
