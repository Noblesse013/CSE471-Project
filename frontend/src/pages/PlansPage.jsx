import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import LoadError from '../components/LoadError.jsx'
import PriceBdt from '../components/PriceBdt.jsx'
import { api } from '../lib/api.js'
import { confirmText, currentPlanKey, planAction, planEndText } from '../lib/myPlan.js'

// UI STYLE: every colour, font and spacing of the plans page.
const STYLES = {
  // UI STYLE: page width and padding, and the green "back" link.
  page: 'mx-auto max-w-6xl px-4 py-10',
  back: 'text-sm text-emerald-700 hover:underline',
  // UI STYLE: heading font and size, and the grey intro lines.
  title: 'mt-2 text-2xl font-semibold text-gray-900',
  intro: 'mt-1 max-w-2xl text-sm text-gray-600',
  // UI STYLE: loading, error and the red checkout error.
  status: 'mt-6 text-sm text-gray-500',
  errorWrap: 'mt-6',
  error: 'mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700',
  // UI STYLE: four columns of plan cards on wide screens, two on tablets, one on phones.
  grid: 'mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4',
  // UI STYLE: one plan card; the current plan gets a green border.
  card: 'flex flex-col rounded-xl border border-gray-200 bg-white p-5 shadow-sm',
  currentCard: 'flex flex-col rounded-xl border-2 border-emerald-500 bg-white p-5 shadow-sm',
  cardHeader: 'flex items-start justify-between gap-2',
  planName: 'text-lg font-semibold text-gray-900',
  // UI STYLE: the green "Your plan" tag and the amber "Starts on" tag.
  currentTag: 'rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white',
  scheduledTag: 'rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900',
  // UI STYLE: the price line (big green amount, grey "/ month").
  price: 'mt-1 text-2xl text-emerald-700',
  perMonth: 'text-sm font-normal text-gray-500',
  // UI STYLE: limits list, features line and grey notes.
  limits: 'mt-4 list-disc space-y-1 pl-5 text-sm text-gray-700',
  features: 'mt-3 text-xs text-gray-500',
  note: 'mt-3 text-xs text-gray-500',
  // UI STYLE: the button row pinned to the card's bottom, and the green buy button.
  footer: 'mt-auto pt-5',
  button: 'w-full rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60',
}

// "3 active events" style words for a plan's limits.
function limitLines(limits) {
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
  return [
    plural(limits.activeEvents, 'active event', 'active events'),
    `${limits.aiRequestsPerMonth} AI requests a month`,
    plural(limits.budgetOptionsPerEvent, 'budget option per event', 'budget options per event'),
  ]
}

// /plans (#70, #80): every plan from GET /api/plans with its price and limits. Hosts see their
// current plan and buy, extend, upgrade or switch through the shared checkout. The "Upgrade"
// links (UPGRADE_PATH) and PLAN_LIMIT_REACHED's upgradePath point here.
export default function PlansPage() {
  const { user } = useAuth()
  const [plans, setPlans] = useState(null)
  const [me, setMe] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)
  const [buying, setBuying] = useState(null)
  const [checkoutError, setCheckoutError] = useState(null)
  const back = user ? `/dashboard/${user.role}` : '/'

  // Loads the plans, and the user's own plan when logged in.
  useEffect(() => {
    let active = true
    const mine = user ? api('/api/subscriptions/me') : Promise.resolve({ data: null })
    Promise.all([api('/api/plans'), mine]).then(
      ([{ data: list }, { data: own }]) => { if (active) { setPlans(list); setMe(own); setError(null) } },
      (loadError) => active && setError(loadError),
    )
    return () => { active = false }
  }, [user, version])

  // Opens the payment page for this plan after the host agrees; the server works out the amount.
  async function buy(plan, action) {
    if (!window.confirm(confirmText(plan, action))) return
    setBuying(plan.key)
    setCheckoutError(null)
    try {
      const { data } = await api('/api/subscriptions/checkout', { method: 'POST', body: { plan: plan.key } })
      window.location.assign(data.url)
    } catch (buyError) {
      setCheckoutError(buyError.message)
      setBuying(null)
    }
  }

  const current = currentPlanKey(me)

  return (
    <main className={STYLES.page}>
      <Link to={back} className={STYLES.back}>← Back</Link>
      <h1 className={STYLES.title}>Plans</h1>
      <p className={STYLES.intro}>
        Every account starts on Starter. Paid plans add more active events, more AI help and fuller reports.
        Each payment covers 30 days and is charged in taka at today's rate.
      </p>
      {me && me.canBuyPlans && <p className={STYLES.intro}>You are on {me.plan.name}. {planEndText(me)}.</p>}
      {me && !me.canBuyPlans && <p className={STYLES.intro}>Plans are bought by hosts for their events.</p>}
      {!user && <p className={STYLES.intro}><Link to="/login" className={STYLES.back}>Log in</Link> as a host to buy a plan.</p>}
      {checkoutError && <p role="alert" className={STYLES.error}>{checkoutError}</p>}

      {error && <div className={STYLES.errorWrap}><LoadError error={error} onRetry={() => setVersion((v) => v + 1)} what="the plans" /></div>}
      {!plans && !error && <p className={STYLES.status}>Loading…</p>}
      {plans && (
        <div className={STYLES.grid}>
          {plans.map((plan) => {
            const action = planAction(plan, me)
            const isCurrent = me && me.canBuyPlans && plan.key === current
            return (
              <section key={plan.key} aria-label={plan.name} className={isCurrent ? STYLES.currentCard : STYLES.card}>
                <div className={STYLES.cardHeader}>
                  <h2 className={STYLES.planName}>{plan.name}</h2>
                  {isCurrent && <span className={STYLES.currentTag}>Your plan</span>}
                  {action.kind === 'scheduled' && <span className={STYLES.scheduledTag}>Next</span>}
                </div>
                <p className={STYLES.price}>
                  {plan.priceUsd === 0 ? 'Free' : <PriceBdt usd={plan.priceUsd} />}
                  {plan.priceUsd > 0 && <span className={STYLES.perMonth}> / month</span>}
                </p>
                <ul className={STYLES.limits}>
                  {limitLines(plan.limits).map((line) => <li key={line}>{line}</li>)}
                </ul>
                <p className={STYLES.features}>{plan.features.join(', ')}</p>
                {action.note && !isCurrent && <p className={STYLES.note}>{action.note}</p>}
                {action.label && (
                  <div className={STYLES.footer}>
                    <button type="button" disabled={buying !== null} onClick={() => buy(plan, action)} className={STYLES.button}>
                      {buying === plan.key ? 'Opening payment…' : action.label}
                    </button>
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}
    </main>
  )
}
