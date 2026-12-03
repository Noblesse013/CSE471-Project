import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { MAX_PHOTOS, MAX_PHOTO_BYTES, PHOTO_TYPES } from '../lib/providers.js'
import ConfirmDialog from './ConfirmDialog.jsx'

// A vendor's profile photos: the saved ones (each with Remove) and newly chosen ones shown as a
// preview before they are uploaded. Uploads go one at a time to POST /api/providers/:id/photos,
// which stores them in Cloudinary. onChange(photos) receives the saved list after every change.
export default function PhotoUploader({ providerId, photos, onChange }) {
  const [pending, setPending] = useState([]) // { key, file, preview, error }
  const [message, setMessage] = useState('')
  const [uploading, setUploading] = useState(false)
  const [toRemove, setToRemove] = useState(null)
  const [removing, setRemoving] = useState(false)
  const previews = useRef(new Set())

  // Free the preview images when the page closes.
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const freeSlots = MAX_PHOTOS - photos.length - pending.length

  function choose(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = '' // choosing the same file again still triggers a change
    setMessage(files.length > freeSlots ? `Only ${Math.max(freeSlots, 0)} more photo(s) fit (at most ${MAX_PHOTOS}).` : '')
    const added = files.slice(0, Math.max(freeSlots, 0)).map((file) => {
      const preview = URL.createObjectURL(file)
      previews.current.add(preview)
      let error = ''
      if (!PHOTO_TYPES.includes(file.type)) error = 'Only JPG, PNG or WebP.'
      else if (file.size > MAX_PHOTO_BYTES) error = 'Larger than 2 MB.'
      return { key: preview, file, preview, error }
    })
    setPending((current) => [...current, ...added])
  }

  function discard(key) {
    URL.revokeObjectURL(key)
    previews.current.delete(key)
    setPending((current) => current.filter((p) => p.key !== key))
  }

  async function uploadAll() {
    setUploading(true)
    setMessage('')
    for (const item of pending.filter((p) => !p.error)) {
      const form = new FormData()
      form.append('photo', item.file)
      try {
        const { data } = await api(`/api/providers/${providerId}/photos`, { method: 'POST', body: form })
        onChange(data)
        discard(item.key)
      } catch (error) {
        setPending((current) => current.map((p) => (p.key === item.key ? { ...p, error: error.message } : p)))
      }
    }
    setUploading(false)
  }

  async function remove() {
    setRemoving(true)
    try {
      const { data } = await api(`/api/providers/${providerId}/photos/${toRemove._id}`, { method: 'DELETE' })
      onChange(data)
      setToRemove(null)
    } catch (error) {
      setMessage(error.message)
      setToRemove(null)
    } finally {
      setRemoving(false)
    }
  }

  const ready = pending.filter((p) => !p.error).length

  return (
    <section aria-labelledby="photos-heading">
      <h2 id="photos-heading" className="text-lg font-semibold text-gray-900">Photos</h2>
      <p className="text-sm text-gray-600">Up to {MAX_PHOTOS} photos. JPG, PNG or WebP, at most 2 MB each.</p>
      {message && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}

      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((photo, index) => (
          <li key={photo._id} className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            <img src={photo.url} alt={`Photo ${index + 1}`} className="aspect-[4/3] w-full object-cover" />
            <button
              type="button"
              onClick={() => setToRemove(photo)}
              className="w-full border-t border-gray-200 py-1.5 text-sm text-red-700 hover:bg-red-50"
            >
              Remove
            </button>
          </li>
        ))}
        {pending.map((item) => (
          <li key={item.key} className={`overflow-hidden rounded-lg border ${item.error ? 'border-red-300' : 'border-dashed border-emerald-400'} bg-white`}>
            <img src={item.preview} alt={`Preview of ${item.file.name}`} className="aspect-[4/3] w-full object-cover opacity-80" />
            <p className={`px-2 pt-1 text-xs ${item.error ? 'text-red-700' : 'text-gray-600'}`}>
              {item.error || 'Not uploaded yet'}
            </p>
            <button
              type="button"
              onClick={() => discard(item.key)}
              disabled={uploading}
              className="w-full py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-60"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap gap-3">
        {freeSlots > 0 && (
          <>
            <input type="file" accept={PHOTO_TYPES.join(',')} multiple onChange={choose} className="sr-only" id="photo-input" />
            <label
              htmlFor="photo-input"
              className="cursor-pointer rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50"
            >
              Choose photos
            </label>
          </>
        )}
        {ready > 0 && (
          <button
            type="button"
            onClick={uploadAll}
            disabled={uploading}
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {uploading ? 'Uploading…' : `Upload ${ready} photo${ready === 1 ? '' : 's'}`}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(toRemove)}
        title="Remove this photo?"
        confirmLabel={removing ? 'Removing…' : 'Remove photo'}
        danger
        busy={removing}
        onConfirm={remove}
        onCancel={() => setToRemove(null)}
      >
        It will no longer show on your profile.
      </ConfirmDialog>
    </section>
  )
}
