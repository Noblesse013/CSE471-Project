import { useEffect, useState } from 'react'
import { api } from './api.js'

// Plans, as other pages show them (#70, #71, #100). The limits themselves live on the server
// (backend/utils/planCheck.js, and the shared plan check #76): pages only show what the API says.

// Where the "Upgrade" links go: the plan pages from #80.
export const UPGRADE_PATH = '/plans'

// A refusal that an upgrade fixes: a reached limit (#70) or a benefit the plan doesn't include,
// such as downloadable reports (#100). Show an upgrade link with these.
export const needsUpgrade = (error) => Boolean(error && ['PLAN_LIMIT_REACHED', 'PLAN_UPGRADE_REQUIRED'].includes(error.code))

// "plus" -> "Plus". Accepts a plan key, or a plan object with a name or key.
export function planName(plan) {
  const text = plan && typeof plan === 'object' ? plan.name || plan.key || plan.id : plan
  if (!text) return ''
  return String(text).charAt(0).toUpperCase() + String(text).slice(1)
}

// { used, limit, plan } -> "2 of 3 active events on your Plus plan"
// limit is null while active events aren't capped yet (before the shared plan check #76).
export function activeEventsText({ used, limit, plan }) {
  const name = planName(plan)
  const events = `${used} active ${used === 1 ? 'event' : 'events'}${name ? ` on your ${name} plan` : ''}`
  if (limit == null) return events
  return `${used} of ${limit} active ${limit === 1 ? 'event' : 'events'}${name ? ` on your ${name} plan` : ''}`
}

// How many active events the host has and how many their plan allows (#70):
// { used, limit, plan, canCreate }, or null while loading or if it couldn't be loaded.
// "Active" = a draft or published event whose date hasn't passed.
export function useActiveEventLimit() {
  const [limit, setLimit] = useState(null)
  useEffect(() => {
    let active = true
    api('/api/events/active-limit').then(
      ({ data }) => { if (active) setLimit(data) },
      () => { if (active) setLimit(null) },
    )
    return () => { active = false }
  }, [])
  return limit
}
