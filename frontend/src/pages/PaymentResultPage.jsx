import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { api } from '../lib/api.js'
import { formatTaka } from '../lib/events.js'
import { PAYMENT_PURPOSE_LABELS, paymentOutcome } from '../lib/payments.js'

// /payment/success, /payment/failed, /payment/cancelled (#78). SSLCOMMERZ's sandbox sends the payer
// back here (through the backend) with ?tran=<tranId>. The page only shows what the server says:
// while the server is still confirming a payment with SSLCOMMERZ it asks again every few seconds.
const POLL_MS = 3000
const MAX_POLLS = 10

const TONES = {
  success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  error: 'border-red-300 bg-red-50 text-red-950',
  waiting: 'border-sky-300 bg-sky-50 text-sky-950',
  neutral: 'border-gray-300 bg-gray-50 text-gray-900',
}

export default function PaymentResultPage({ result }) {
  const [params] = useSearchParams()
  const tranId = params.get('tran')
  const { user, loading } = useAuth()
  const [payment, setPayment] = useState(null)
  const [loaded, setLoaded] = useState(!tranId)
  const [polls, setPolls] = useState(0)
  const loggedIn = Boolean(user)

  // Load the payment; while the server is still confirming it, ask again every few seconds
  // (about half a minute at most).
  useEffect(() => {
    if (!tranId || !loggedIn) return undefined
    let active = true
    let timer = null
    let count = 0
    const load = () => api(`/api/payments/${encodeURIComponent(tranId)}`).then(
      ({ data }) => {
        if (!active) return
        setPayment(data)
        setLoaded(true)
        if (paymentOutcome(result, data).waiting && count < MAX_POLLS) {
          count += 1
          setPolls(count)
          timer = setTimeout(load, POLL_MS)
        }
      },
      () => { if (active) setLoaded(true) },
    )
    load()
    return () => { active = false; clearTimeout(timer) }
  }, [tranId, loggedIn, result])

  const outcome = paymentOutcome(result, payment)

  if (loading) return null
  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <h1 className="text-2xl font-semibold text-gray-900">Payment</h1>
        <p className="mt-3 text-gray-700">
          <Link to="/login" className="font-medium text-emerald-700 underline">Log in</Link> to see how your payment went.
        </p>
      </main>
    )
  }
  if (!loaded) return <main className="mx-auto max-w-xl px-4 py-12 text-gray-500">Checking your payment…</main>

  const stillWaiting = outcome.waiting && polls >= MAX_POLLS
  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <section role="status" aria-live="polite" className={`rounded-xl border p-6 ${TONES[outcome.tone]}`}>
        <h1 className="text-2xl font-semibold">{outcome.title}</h1>
        <p className="mt-2">
          {stillWaiting ? 'This is taking longer than usual. The page you paid from will show the payment once it is confirmed.' : outcome.text}
        </p>
        {payment && (
          <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
            <dt className="opacity-75">For</dt><dd>{PAYMENT_PURPOSE_LABELS[payment.purpose] || payment.purpose}</dd>
            <dt className="opacity-75">Amount</dt><dd>{formatTaka(payment.amountBdt)}</dd>
            <dt className="opacity-75">Reference</dt><dd className="break-all font-mono text-xs">{payment.tranId}</dd>
          </dl>
        )}
        <p className="mt-4 text-xs opacity-75">SSLCOMMERZ sandbox: no real money is charged.</p>
      </section>
      <p className="mt-6">
        <Link to={(payment && payment.returnPath) || `/dashboard/${user.role}`} className="font-medium text-emerald-700 hover:underline">
          ← Back
        </Link>
      </p>
    </main>
  )
}
