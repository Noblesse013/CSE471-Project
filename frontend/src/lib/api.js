// The one way to call the backend. Always sends the login cookie (credentials: 'include').
//
//   const { data } = await api('/api/auth/me')
//   await api('/api/events', { method: 'POST', body: { title: 'Wedding' } })
//
// Failed requests throw an ApiError with the backend's status, code and message, e.g.
//   catch (error) { if (error.code === 'EMAIL_TAKEN') ... else setMessage(error.message) }

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:1024'

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', `Can't reach the server at ${API_URL}. Is the backend running?`)
  }

  const json = await res.json().catch(() => null)
  if (!res.ok || !json || json.success === false) {
    const error = json && json.error
    throw new ApiError(res.status, error ? error.code : 'UNKNOWN_ERROR', error ? error.message : `Request failed (${res.status}).`)
  }
  return json
}
