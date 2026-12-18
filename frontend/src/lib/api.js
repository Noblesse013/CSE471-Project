// The one way to call the backend. Always sends the login cookie (credentials: 'include').
//
//   const { data } = await api('/api/auth/me')
//   await api('/api/events', { method: 'POST', body: { title: 'Wedding' } })
//
// Failed requests throw an ApiError with the backend's status, code and message, e.g.
//   catch (error) { if (error.code === 'EMAIL_TAKEN') ... else setMessage(error.message) }

// (import.meta.env is missing outside Vite, e.g. in `npm test`.)
export const API_URL = (import.meta.env && import.meta.env.VITE_API_URL) || 'http://localhost:1024'

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message)
    this.status = status
    this.code = code
    // The whole error object from the API, for codes that carry more than a message
    // (e.g. DUPLICATE_LISTING includes the old post in `duplicate`).
    this.details = details
  }
}

// A FormData body (file uploads) is sent as it is; the browser sets its multipart Content-Type.
export async function api(path, { method = 'GET', body } = {}) {
  const isForm = body instanceof FormData
  let res
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined || isForm ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined || isForm ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', `Can't reach the server at ${API_URL}. Is the backend running?`)
  }

  const json = await res.json().catch(() => null)
  if (!res.ok || !json || json.success === false) {
    const error = json && json.error
    throw new ApiError(res.status, error ? error.code : 'UNKNOWN_ERROR', error ? error.message : `Request failed (${res.status}).`, error || null)
  }
  return json
}

// The file name in a Content-Disposition header, e.g. attachment; filename="report.csv" -> report.csv.
export function fileNameFrom(disposition, fallback = 'download') {
  const match = /filename="?([^";]+)"?/i.exec(disposition || '')
  return match ? match[1] : fallback
}

// Downloads a file from the backend (e.g. a CSV report, #100) and saves it in the browser.
// Errors throw an ApiError, like api().
export async function apiDownload(path, fallbackName) {
  let res
  try {
    res = await fetch(`${API_URL}${path}`, { credentials: 'include' })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', `Can't reach the server at ${API_URL}. Is the backend running?`)
  }
  if (!res.ok) {
    const json = await res.json().catch(() => null)
    const error = json && json.error
    throw new ApiError(res.status, error ? error.code : 'UNKNOWN_ERROR', error ? error.message : `Download failed (${res.status}).`, error || null)
  }
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = fileNameFrom(res.headers.get('Content-Disposition'), fallbackName)
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
