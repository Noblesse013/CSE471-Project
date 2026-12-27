import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { vendorSearchPath } from '../lib/vendorBrowse.js'

// "What are you looking for?": one box that understands "caterer in Gulshan" and opens the
// vendors page with that type and area picked (lib/vendorBrowse.js). Used in the home page hero
// and again at its end. `id` must be unique on the page.
export default function VendorSearchBox({ id, className = '', compact = false }) {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const errorId = `${id}-error`

  function search(event) {
    event.preventDefault()
    const path = vendorSearchPath(text)
    if (!path) {
      setError('Type a vendor type or an area, for example "caterer in Gulshan".')
      return
    }
    navigate(path)
  }

  const height = compact ? 'h-12' : 'h-14'
  return (
    <div className={className}>
      <form onSubmit={search} noValidate role="search" className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
        <label htmlFor={id} className="sr-only">What are you looking for?</label>
        <input
          id={id}
          type="search"
          value={text}
          maxLength={100}
          onChange={(e) => { setText(e.target.value); setError('') }}
          placeholder="Venue, caterer or area…"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className={`input ${height} text-base sm:flex-1`}
        />
        <button type="submit" className={`btn btn-dark ${height} px-7`}>
          Search
        </button>
      </form>
      {error && <p id={errorId} role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  )
}
