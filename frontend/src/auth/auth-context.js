import { createContext, useContext } from 'react'

export const AuthContext = createContext(null)

// const { user, loading, login, register, logout } = useAuth()
// user is null when logged out. loading is true until the first check with the server is done.
export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>.')
  return value
}
