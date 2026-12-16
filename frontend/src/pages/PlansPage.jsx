import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'

// /plans (#70): where the "Upgrade plan" links go so they don't land on the 404 page. The real
// purchase and upgrade flow is #80, reading the plan table from #75; this page only gives the
// overview in the meantime.
const PLANS = [
  {
    name: 'Starter',
    price: 'Free',
    limits: ['1 active event', '10 AI requests a month', '1 budget option per event'],
    also: 'Equal splits, basic contributions and on-screen reports',
  },
  {
    name: 'Plus',
    price: '$15',
    limits: ['3 active events', '30 AI requests a month', '2 budget options per event'],
    also: 'Custom splits, sponsorship offers, Telegram reminders and downloadable reports',
  },
  {
    name: 'Pro',
    price: '$25',
    limits: ['5 active events', '60 AI requests a month', '5 budget options per event'],
    also: 'Sponsorship fulfilment and detailed reports',
  },
  {
    name: 'Enterprise',
    price: '$45',
    limits: ['10 active events', '100 AI requests a month', '10 budget options per event'],
    also: 'Everything in Pro and consolidated reports',
  },
]

export default function PlansPage() {
  const { user } = useAuth()
  const back = user ? `/dashboard/${user.role}` : '/'

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <Link to={back} className="text-sm text-emerald-700 hover:underline">← Back</Link>
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Plans</h1>
      <p className="mt-1 max-w-2xl text-sm text-gray-600">
        Every account starts on Starter. Paid plans add more active events, more AI help and fuller reports.
      </p>
      <p className="mt-2 text-sm text-amber-800">
        Buying or upgrading a plan opens with the subscriptions release. Until then these buttons only link here.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((plan) => (
          <section key={plan.name} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-gray-900">{plan.name}</h2>
            <p className="mt-1 text-2xl font-bold text-emerald-700">
              {plan.price}
              {plan.price !== 'Free' && <span className="text-sm font-normal text-gray-500"> / month</span>}
            </p>
            <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-gray-700">
              {plan.limits.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <p className="mt-3 text-xs text-gray-500">{plan.also}</p>
          </section>
        ))}
      </div>
    </main>
  )
}
