import { Link } from 'react-router-dom'
import { Kite, Sparkle } from '../components/Stickers.jsx'

// Any unknown address. Pages can reuse it for a record that doesn't exist (e.g. "Vendor not found").
// A kite that drifted off course, since the page did too.
export default function NotFoundPage({ title = 'Page not found', message = '' }) {
  return (
    <main className="page-narrow page-enter text-center">
      <div aria-hidden="true" className="relative mx-auto h-48 w-40">
        <Kite className="float absolute inset-x-6 top-0 h-48" />
        <Sparkle className="twinkle absolute top-4 left-0 w-7" />
        <Sparkle className="twinkle-late absolute right-0 bottom-12 w-5" colour="#00a9a6" />
      </div>
      <p className="eyebrow mt-4">Lost the string</p>
      <h1 className="page-title mt-3">{title}</h1>
      {message && <p className="mt-2 text-gray-600">{message}</p>}
      <Link to="/" className="btn btn-primary mt-6">Go to the home page</Link>
    </main>
  )
}
