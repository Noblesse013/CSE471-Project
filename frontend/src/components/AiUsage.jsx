import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'

// "AI requests: 4 of 10 this month" (#68). Put it next to every AI button (#71 – #74), and pass a
// new refreshKey after each AI request so the count updates:
//
//   <AiUsage refreshKey={aiRuns} />
//
// Hosts only (GET /api/ai/usage). Shows nothing if the count can't be loaded: the AI button's own
// error says what went wrong.
export default function AiUsage({ refreshKey = 0 }) {
  const [usage, setUsage] = useState(null)

  useEffect(() => {
    let active = true
    api('/api/ai/usage').then(
      ({ data }) => { if (active) setUsage(data) },
      () => { if (active) setUsage(null) },
    )
    return () => { active = false }
  }, [refreshKey])

  if (!usage) return null
  const left = usage.limit - usage.used
  const resets = new Date(`${usage.resetsOn}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  return (
    <p aria-live="polite" className={`text-xs ${left > 0 ? 'text-gray-500' : 'text-red-700'}`}>
      AI requests: {usage.used} of {usage.limit} this month
      {left > 0 ? ` · resets on ${resets}` : ` · none left until ${resets}`}
    </p>
  )
}
