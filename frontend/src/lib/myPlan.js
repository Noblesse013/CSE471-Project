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
