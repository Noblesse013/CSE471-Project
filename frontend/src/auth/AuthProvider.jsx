import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { AuthContext } from './auth-context.js'

// Knows who is logged in. Asks the server once on start (the login cookie survives page reloads).
export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api('/api/auth/me')
      .then(({ data }) => active && setUser(data.user))
      .catch(() => active && setUser(null))
      .finally(() => active && setLoading(false))
    return () => { active = false }
  }, [])

  // Both return the page to open next (the role's dashboard).
  const login = useCallback(async (email, password) => {
    const { data } = await api('/api/auth/login', { method: 'POST', body: { email, password } })
    setUser(data.user)
    return data.redirectTo
  }, [])

  const register = useCallback(async (form) => {
    const { data } = await api('/api/auth/register', { method: 'POST', body: form })
    setUser(data.user)
    return data.redirectTo
  }, [])

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } finally {
      setUser(null)
    }
  }, [])

  const value = useMemo(() => ({ user, loading, login, register, logout }), [user, loading, login, register, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
