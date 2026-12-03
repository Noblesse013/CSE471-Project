import { useState } from 'react'
import { API_URL, api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { DOCUMENT_FILE_TYPES, MAX_DOCUMENT_BYTES } from '../lib/providers.js'
import ConfirmDialog from './ConfirmDialog.jsx'

const sizeLabel = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

// One business document (#19): what is uploaded now (name, time, View) and a picker to upload or
// replace it. Files go to POST /api/providers/:id/documents and are stored privately; "View" opens
// them through the API, which only lets the owner and admins in.
// onUploaded(credential) receives the updated credential. `approved`: replacing sends it back to review.
export default function DocumentUploadBox({ providerId, docType, label, description, document, approved, onUploaded }) {
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const inputId = `file-${docType}`

  function choose(event) {
    const chosen = event.target.files && event.target.files[0]
    event.target.value = '' // choosing the same file again still triggers a change
    setError('')
    setFile(null)
    if (!chosen) return
    if (!DOCUMENT_FILE_TYPES.includes(chosen.type)) setError('Only PDF, JPG or PNG files.')
    else if (chosen.size > MAX_DOCUMENT_BYTES) setError(`This file is ${sizeLabel(chosen.size)}. The limit is 4 MB.`)
    else setFile(chosen)
  }

  async function upload() {
    setConfirming(false)
    setUploading(true)
    setError('')
    const form = new FormData()
    form.append('type', docType)
    form.append('file', file)
    try {
      const { data } = await api(`/api/providers/${providerId}/documents`, { method: 'POST', body: form })
      setFile(null)
      onUploaded(data)
    } catch (uploadError) {
      setError(uploadError.message)
    } finally {
      setUploading(false)
    }
  }

  return (
    <li className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium text-gray-900">{label}</h3>
          {description && <p className="text-sm text-gray-600">{description}</p>}
        </div>
        {document
          ? <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">Uploaded</span>
          : <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">Missing</span>}
      </div>

      {document && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-gray-50 px-3 py-2 text-sm">
          <span className="min-w-0 text-gray-800">
            <span className="block truncate font-medium">{document.fileName || label}</span>
            <span className="text-gray-500">
              Uploaded {formatDhaka(document.uploadedAt, { dateStyle: 'medium', timeStyle: 'short' })}
              {document.bytes > 0 && ` · ${sizeLabel(document.bytes)}`}
            </span>
          </span>
          {document.fileUrl
            ? (
              <a href={`${API_URL}${document.fileUrl}`} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 hover:underline">
                View
              </a>
            )
            : <span className="text-gray-500">Sent as a link earlier. Upload the file again.</span>}
        </div>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input id={inputId} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={choose} disabled={uploading} className="sr-only" />
        <label htmlFor={inputId} className={`cursor-pointer rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
          {file ? 'Choose another file' : document ? 'Replace file' : 'Choose file'}
        </label>
        {file && (
          <>
            <span className="min-w-0 truncate text-sm text-gray-700">{file.name} ({sizeLabel(file.size)})</span>
            <button
              type="button"
              onClick={() => (approved ? setConfirming(true) : upload())}
              disabled={uploading}
              className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {uploading ? 'Uploading…' : 'Upload'}
            </button>
          </>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-500">PDF, JPG or PNG, at most 4 MB.</p>

      <ConfirmDialog
        open={confirming}
        title="Send your documents back to review?"
        confirmLabel="Upload and re-submit"
        cancelLabel="Cancel"
        onConfirm={upload}
        onCancel={() => setConfirming(false)}
      >
        You are already approved. Changing a document means an admin has to check your documents again,
        and hosts won&apos;t see your profile until they approve it.
      </ConfirmDialog>
    </li>
  )
}
