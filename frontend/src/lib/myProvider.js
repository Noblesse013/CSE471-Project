import { useCallback, useEffect, useState } from 'react'
import { api } from './api.js'

// The logged-in vendor's own profile (GET /api/providers/me), fresh from the server on every load.
// { provider, setProvider, missing, error, reload }: `missing` is true when they haven't created one
// yet; `provider` stays null until it has loaded. reload() asks again (Try again, or to pick up an
// admin's decision); the profile already on screen stays until the new one arrives.
export function useMyProvider() {
  const [provider, setProvider] = useState(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    api('/api/providers/me').then(
      ({ data }) => {
        if (!active) return
        setProvider(data)
        setError(null)
      },
      (loadError) => {
        if (!active) return
        if (loadError.code === 'PROFILE_NOT_FOUND') setMissing(true)
        else setError(loadError)
      },
    )
    return () => { active = false }
  }, [version])

  const reload = useCallback(() => {
    setError(null)
    setVersion((v) => v + 1)
  }, [])

  return { provider, setProvider, missing, error, reload }
}
