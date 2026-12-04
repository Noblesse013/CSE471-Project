import { Link } from 'react-router-dom'

// Any unknown address. Pages can reuse it for a record that doesn't exist (e.g. "Vendor not found").
export default function NotFoundPage({ title = 'Page not found', message = '' }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-gray-900">{title}</h1>
      {message && <p className="mt-2 text-gray-600">{message}</p>}
      <Link to="/" className="mt-4 inline-block text-emerald-700 underline">Go to the home page</Link>
    </main>
  )
}
