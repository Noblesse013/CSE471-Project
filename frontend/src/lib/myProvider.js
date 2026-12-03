import { useEffect, useState } from 'react'
import { api } from './api.js'

// The logged-in vendor's own profile (GET /api/providers/me).
// { provider, setProvider, missing, error }: `missing` is true when they haven't created one yet;
// `provider` stays null until it has loaded.
export function useMyProvider() {
  const [provider, setProvider] = useState(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    api('/api/providers/me').then(
      ({ data }) => active && setProvider(data),
      (loadError) => {
        if (!active) return
        if (loadError.code === 'PROFILE_NOT_FOUND') setMissing(true)
        else setError(loadError)
      },
    )
    return () => { active = false }
  }, [])

  return { provider, setProvider, missing, error }
}
