// The coordinator's "collect now" board (components/CollectNowBoard.jsx): every food post that fits
// one of their open requests, the one about to close first, so food is collected before it spoils.

export const URGENT_MS = 60 * 60 * 1000 // under an hour left: the card pulses

// How pressing one post is: 'now' (under an hour left), 'today' (open, more time), 'later' (pickup
// hasn't opened yet) or 'over' (closed or nothing left).
export function urgency(listing, now) {
  const start = new Date(listing.pickupStart).getTime()
  const end = new Date(listing.pickupEnd).getTime()
  if (!(listing.remainingQuantity > 0) || !Number.isFinite(end) || now >= end) return 'over'
  if (Number.isFinite(start) && now < start) return 'later'
  return end - now <= URGENT_MS ? 'now' : 'today'
}

const ORDER = { now: 0, today: 1, later: 2 }

// `lists` is [{ request, matches }] from GET /api/food-requests/:id/matches for each open request.
// A post that fits several requests appears once, held for its best-scoring request, with how many
// other requests it also fits. Closing soonest first; posts not open yet after, opening soonest first.
export function collectBoard(lists, now) {
  const byPost = new Map()
  for (const { request, matches } of lists) {
    if (!(request.stillNeeded > 0)) continue
    for (const match of matches || []) {
      const id = String(match.listing._id)
      const seen = byPost.get(id)
      if (!seen) byPost.set(id, { match, request, alsoFits: 0 })
      else {
        seen.alsoFits += 1
        if (match.score > seen.match.score) Object.assign(seen, { match, request })
      }
    }
  }
  return [...byPost.values()]
    .map((entry) => ({ ...entry, urgency: urgency(entry.match.listing, now) }))
    .filter((entry) => entry.urgency !== 'over')
    .sort((a, b) => {
      if (ORDER[a.urgency] !== ORDER[b.urgency]) return ORDER[a.urgency] - ORDER[b.urgency]
      const key = a.urgency === 'later' ? 'pickupStart' : 'pickupEnd'
      return new Date(a.match.listing[key]) - new Date(b.match.listing[key])
    })
}
