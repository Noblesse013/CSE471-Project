import { createContext, useContext } from 'react'

export const AuthContext = createContext(null)

// const { user, loading, checkError, retryCheck, login, register, acceptSession, logout } = useAuth()
// - user: the logged-in user, or null.
// - loading: true while asking the server who is logged in.
// - checkError: set when that check failed (offline, server error). We then don't know whether the
//   user is logged in, so don't send them to the login page. Show the error and retryCheck() instead.
// - acceptSession(user) is for a server route that already started the session (collector setup).
// - logout() throws if the server didn't confirm it.
export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>.')
  return value
}
