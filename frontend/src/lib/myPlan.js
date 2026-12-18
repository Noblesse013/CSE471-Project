// The "My plan" box (#80): words and numbers from GET /api/subscriptions/me. The server decides
// the plan, its limits and the usage; these helpers only turn them into what the box shows.
import { formatDhaka } from './events.js'

// How full a usage bar is, 0 to 100 (a limit of 0 or less shows a full bar).
export function usagePercent(used, limit) {
  if (!(limit > 0)) return 100
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)))
}

// The usage lines: [{ key, label, text: "4 of 30", percent, full }].
export function usageLines(usage) {
  if (!usage) return []
  const line = (key, label, { used, limit }) => ({ key, label, text: `${used} of ${limit}`, percent: usagePercent(used, limit), full: used >= limit })
  return [
    line('aiRequests', 'AI requests this month', usage.aiRequests),
    line('activeEvents', 'Active events', usage.activeEvents),
  ]
}

// "Ends on 17 January 2027" for a paid plan, or Starter's "Free, no end date".
export function planEndText(me) {
  if (!me || me.status !== 'active' || !me.endsOn) return 'Free, no end date'
  return `Ends on ${formatDhaka(me.endsOn, { dateStyle: 'long' })}`
}

// "Plus starts on 17 January 2027" when a downgrade is waiting, otherwise null.
export function scheduledText(me) {
  if (!me || !me.scheduled) return null
  return `${me.scheduled.plan.name} starts on ${formatDhaka(me.scheduled.startsAt, { dateStyle: 'long' })}`
}

// The current plan's key: the running paid plan, or Starter.
export const currentPlanKey = (me) => (me && me.status === 'active' ? me.plan.key : 'starter')

// What the plans page offers on one plan card for this user, following the server's plan-change
// rules (docs/SUBSCRIPTION_CHECKOUT.md). -> { kind, label, note }
//   kind: current | extend | buy | upgrade | downgrade | scheduled | none (no button)
// Only hosts (canBuyPlans, decision #91) get buttons; Starter never has a checkout.
export function planAction(plan, me) {
  if (!me || !me.canBuyPlans) return { kind: 'none', label: null, note: null }
  const current = currentPlanKey(me)
  if (me.scheduled && me.scheduled.plan.key === plan.key) {
    return { kind: 'scheduled', label: null, note: `Starts on ${formatDhaka(me.scheduled.startsAt, { dateStyle: 'long' })}` }
  }
  if (plan.key === 'starter') {
    return current === 'starter'
      ? { kind: 'current', label: null, note: 'Your plan' }
      : { kind: 'none', label: null, note: 'Your account returns to Starter when your paid plan ends.' }
  }
  if (plan.key === current) return { kind: 'extend', label: 'Add 30 days', note: 'Your plan' }
  if (current === 'starter') return { kind: 'buy', label: `Buy ${plan.name}`, note: null }
  if (plan.priceUsd > me.plan.priceUsd) return { kind: 'upgrade', label: `Upgrade to ${plan.name}`, note: null }
  return { kind: 'downgrade', label: `Switch to ${plan.name}`, note: null }
}

// The question asked before opening the payment page for this action.
export function confirmText(plan, action) {
  switch (action.kind) {
    case 'extend': return `Pay for 30 more days of ${plan.name}? They start when your current period ends.`
    case 'upgrade': return `Upgrade to ${plan.name} now? It runs for 30 days from today and your current plan ends today, with no refund for the days left.`
    case 'downgrade': return `Switch to ${plan.name}? It starts when your current plan ends and runs for 30 days.`
    default: return `Buy ${plan.name} for 30 days, starting today?`
  }
}
