import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { AuthContext } from './auth-context.js'

// Knows who is logged in. Asks the server once on start (the login cookie survives page reloads).
export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  // Set when the server couldn't be asked (offline, server error). Then we don't know whether
  // the user is logged in, so pages must not treat them as logged out. retryCheck() asks again.
  const [checkError, setCheckError] = useState(null)

  // Asks the server who is logged in. State only changes once it answers.
  const fetchSession = useCallback(() => api('/api/auth/me').then(
    ({ data }) => {
      setUser(data.user)
      setCheckError(null)
      setLoading(false)
    },
    (error) => {
      setUser(null)
      // Only a 401 means "logged out". Anything else means "couldn't check".
      setCheckError(error.status === 401 ? null : error)
      setLoading(false)
    },
  ), [])

  useEffect(() => {
    fetchSession()
  }, [fetchSession])

  // For the "Try again" button.
  const checkSession = useCallback(() => {
    setLoading(true)
    setCheckError(null)
    return fetchSession()
  }, [fetchSession])

  // Both return the page to open next (the role's dashboard).
  const login = useCallback(async (email, password) => {
    const { data } = await api('/api/auth/login', { method: 'POST', body: { email, password } })
    setUser(data.user)
    setCheckError(null)
    return data.redirectTo
  }, [])

  const register = useCallback(async (form) => {
    const { data } = await api('/api/auth/register', { method: 'POST', body: form })
    setUser(data.user)
    setCheckError(null)
    return data.redirectTo
  }, [])

  // After a collector sets their password, the server has already created the session.
  const acceptSession = useCallback((nextUser) => {
    setUser(nextUser)
    setCheckError(null)
    setLoading(false)
  }, [])

  // Throws if the server didn't confirm. The user stays logged in locally, because the
  // session cookie still works, so the page can show the error and let them try again.
  // A 401 means the session had already ended (e.g. logged out in another tab), so that counts as done.
  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } catch (error) {
      if (error.status !== 401) throw error
    }
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, loading, checkError, retryCheck: checkSession, login, register, acceptSession, logout }),
    [user, loading, checkError, checkSession, login, register, acceptSession, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
