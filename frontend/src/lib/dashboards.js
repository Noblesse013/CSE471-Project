// Small pure helpers behind the vendor, coordinator and collector dashboards, kept here so they
// can be tested without a browser. Everything is worked out from what the API already returns.

// ---- Vendor -------------------------------------------------------------------------------

// The steps that make a vendor profile ready for hosts, each with where to do it.
// provider: GET /api/providers/me. Returns [{ key, label, hint, done, to, action }].
export function vendorChecklist(provider) {
  const p = provider || {}
  const status = (p.credential && p.credential.status) || 'not_submitted'
  const photos = (p.photos || []).length
  const activePackages = (p.packages || []).filter((pkg) => pkg.isActive).length
  return [
    {
      key: 'verified',
      label: 'Get verified',
      hint: status === 'pending'
        ? 'Your documents are with an admin.'
        : status === 'rejected'
          ? 'An admin asked for changes. Check the note and send them again.'
          : 'Hosts only see vendors an admin has approved.',
      done: status === 'approved',
      to: '/vendor/documents',
      action: status === 'pending' ? 'View documents' : 'Send documents',
    },
    {
      key: 'description',
      label: 'Describe your business',
      hint: 'A few lines about what you offer.',
      done: Boolean(p.description && p.description.trim()),
      to: '/vendor/profile/edit',
      action: 'Write it',
    },
    {
      key: 'phone',
      label: 'Add a phone number',
      hint: 'So hosts can call you.',
      done: Boolean(p.phone && p.phone.trim()),
      to: '/vendor/profile/edit',
      action: 'Add phone',
    },
    {
      key: 'photos',
      label: 'Add a photo',
      hint: photos ? `${photos} added. The first one is your card picture.` : 'The first photo becomes your card picture.',
      done: photos > 0,
      to: '/vendor/profile/edit',
      action: 'Add photos',
    },
    {
      key: 'package',
      label: 'Offer a package',
      hint: 'Hosts compare vendors by starting price.',
      done: activePackages > 0,
      to: activePackages || (p.packages || []).length ? '/vendor/packages' : '/vendor/packages/new',
      action: (p.packages || []).length ? 'Turn one on' : 'Create one',
    },
  ]
}

// The same total the public search uses (backend estimatePackage + packageTotal) when no guest
// count is given: the price at the smallest headcount the package and venue allow.
function packageStartPrice(pkg, capacity) {
  if (!pkg || !pkg.isActive || !Number.isSafeInteger(pkg.price) || pkg.price < 0) return null
  const maxGuests = pkg.maxGuests ?? capacity.maxGuests ?? Infinity
  const headcount = Math.max(pkg.minGuests || 1, capacity.minGuests || 1)
  if (headcount > maxGuests) return null
  if (pkg.pricingType === 'flat') return pkg.price
  if (pkg.pricingType === 'per_guest') return pkg.price * headcount
  return null
}

// The vendor's own profile in the shape /api/search/providers gives VendorCard.
export function vendorCardFromProfile(provider) {
  const p = provider || {}
  const capacity = p.capacity || {}
  const prices = (p.packages || []).map((pkg) => packageStartPrice(pkg, capacity)).filter((n) => n !== null)
  return {
    _id: p._id,
    name: p.name,
    category: p.category,
    location: p.location,
    capacity,
    photo: p.photos && p.photos.length ? p.photos[0].url : null,
    lowestEstimate: prices.length ? Math.min(...prices) : null,
  }
}

// ---- Coordinator --------------------------------------------------------------------------

const ACTIVE = ['assigned', 'collected', 'in_transit']

// What the coordinator should do next, most urgent first. Each item: { key, tone, title, detail, to, action }.
//   requests:     GET /api/food-requests/mine (with suggestions)
//   reservations: GET /api/reservations/mine  (each with .pickup or null)
//   pickups:      GET /api/pickups
export function coordinatorTodos({ requests = [], reservations = [], pickups = [] }) {
  const todos = []

  for (const pickup of pickups.filter((p) => p.late && ACTIVE.concat('pending').includes(p.status))) {
    todos.push({
      key: `late-${pickup._id}`,
      tone: 'red',
      title: `${pickup.foodName} wasn't collected in time`,
      detail: pickup.collector && pickup.collector.name
        ? `${pickup.collector.name} · the pickup window has ended.`
        : 'The pickup window has ended.',
      to: `/pickups/${pickup._id}`,
      action: 'Open pickup',
    })
  }

  for (const pickup of pickups.filter((p) => p.status === 'pending')) {
    if (pickup.late) continue
    todos.push({
      key: `assign-${pickup._id}`,
      tone: 'amber',
      title: `Choose a collector for ${pickup.foodName}`,
      detail: pickup.pickupLocation ? `Pick up from ${pickup.pickupLocation}` : 'No collector yet.',
      to: `/pickups/${pickup._id}`,
      action: 'Assign',
    })
  }

  for (const pickup of pickups.filter((p) => p.revisedArrivalTime && ACTIVE.includes(p.status) && !p.late)) {
    todos.push({
      key: `delayed-${pickup._id}`,
      tone: 'amber',
      title: `${pickup.foodName} is running late`,
      detail: pickup.collector && pickup.collector.name ? `${pickup.collector.name} shared a new arrival time.` : 'A new arrival time was shared.',
      to: `/pickups/${pickup._id}`,
      action: 'See ETA',
    })
  }

  for (const reservation of reservations) {
    if (reservation.status !== 'active') continue
    if (reservation.pickup && reservation.pickup.status !== 'cancelled') continue
    const food = (reservation.listing && reservation.listing.title) || 'Reserved food'
    todos.push({
      key: `arrange-${reservation._id}`,
      tone: 'emerald',
      title: `Arrange a pickup for ${food}`,
      detail: reservation.donor && reservation.donor.name ? `Reserved from ${reservation.donor.name}.` : 'You reserved it. Now send a collector.',
      to: `/food/requests/${reservation.request}`,
      action: 'Arrange pickup',
    })
  }

  const withFood = requests
    .filter((r) => r.suggestions && r.suggestions.count > 0)
    .sort((a, b) => b.suggestions.best.score - a.suggestions.best.score)
  for (const request of withFood) {
    const best = request.suggestions.best || {}
    const more = request.suggestions.count - 1
    const facts = [
      typeof best.score === 'number' && `${Math.round(best.score)}/100 match`,
      typeof best.distanceKm === 'number' && `${best.distanceKm < 1 ? best.distanceKm.toFixed(2) : best.distanceKm.toFixed(1)} km away`,
      best.coversNeed && 'enough for all of it',
      more > 0 && `${more} more ${more === 1 ? 'match' : 'matches'}`,
    ].filter(Boolean)
    todos.push({
      key: `reserve-${request._id}`,
      tone: 'emerald',
      title: best.title ? `Reserve ${best.title}` : 'Food fits one of your requests',
      detail: facts.length ? facts.join(' · ') : 'A donor has food that fits your request.',
      to: `/food/requests/${request._id}#suggested-food`,
      action: 'Reserve',
    })
  }

  return todos
}

// ---- Collector ----------------------------------------------------------------------------

// The pickup to do next: the first one still in progress (the list comes sorted by time).
export function nextPickup(pickups) {
  return (pickups || []).find((p) => ACTIVE.includes(p.status)) || null
}

// "Starts in 40 min", "Window ends in 1 h 5 min", "Window ended", or '' without a window.
export function windowCountdown(pickup, now = Date.now()) {
  if (!pickup || !pickup.pickupWindowStart || !pickup.pickupWindowEnd) return ''
  const start = new Date(pickup.pickupWindowStart).getTime()
  const end = new Date(pickup.pickupWindowEnd).getTime()
  if (now < start) return `Starts in ${duration(start - now)}`
  if (now < end) return `Window ends in ${duration(end - now)}`
  return 'Window ended'
}

function duration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

// A Google Maps search for an address. Needs no API key.
export function mapsLink(address) {
  if (!address || !String(address).trim()) return null
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(address).trim())}`
}

// ---- Shared -------------------------------------------------------------------------------

// "Sabbir Ahmed" -> "SA", "Tareq" -> "T".
export function initials(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => part[0].toUpperCase()).join('')
}

const DHAKA_DAY = { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }
const dhakaDay = (date) => new Date(date).toLocaleDateString('en-CA', DHAKA_DAY)
const clock = (date) => new Date(date).toLocaleTimeString('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit' })

// "Today", "Tomorrow", "Yesterday" or "13 Dec", in Dhaka time.
export function dayWord(date, now = Date.now()) {
  const day = dhakaDay(date)
  const today = dhakaDay(now)
  const shift = (days) => dhakaDay(new Date(now).getTime() + days * 86400000)
  if (day === today) return 'Today'
  if (day === shift(1)) return 'Tomorrow'
  if (day === shift(-1)) return 'Yesterday'
  return new Date(date).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short' })
}

// A pickup window in a few words: "Today, 1:39 – 7:39 PM" or "Today 9:00 PM – Tomorrow 1:00 AM".
export function shortWindow(start, end, now = Date.now()) {
  if (!start) return ''
  if (!end) return `${dayWord(start, now)}, ${clock(start)}`
  if (dhakaDay(start) === dhakaDay(end)) {
    const [a, b] = [clock(start), clock(end)]
    const sameHalf = a.slice(-2) === b.slice(-2)
    return `${dayWord(start, now)}, ${sameHalf ? a.slice(0, -3) : a} – ${b}`
  }
  return `${dayWord(start, now)} ${clock(start)} – ${dayWord(end, now)} ${clock(end)}`
}

// The numbers in the coordinator's bento box. "Today" is the pickup window's day in Dhaka.
export function coordinatorBento({ pickups = [], requests = [], collectors = [], now = Date.now() }) {
  const today = dhakaDay(now)
  const onDay = (p) => dhakaDay(p.pickupWindowStart || p.scheduledPickupTime) === today
  const todays = pickups.filter((p) => onDay(p) && p.status !== 'cancelled')
  return {
    today: todays.length,
    waiting: todays.filter((p) => p.status === 'pending').length,
    moving: todays.filter((p) => ACTIVE.includes(p.status)).length,
    delivered: todays.filter((p) => p.status === 'delivered').length,
    late: pickups.filter((p) => p.late && p.status !== 'cancelled' && p.status !== 'delivered').length,
    needFood: requests.filter((r) => r.status === 'pending').length,
    reserved: requests.filter((r) => r.status === 'matched').length,
    available: collectors.filter((c) => c.isActive && c.availability === 'available').map((c) => c.name),
  }
}

// ---- Donor --------------------------------------------------------------------------------

const OPEN_POST = ['open', 'partially_reserved']

// The numbers in the donor's bento box, from GET /api/food-listings/mine.
//   reservedByUnit: { kg: 10, meal_box: 25 }: how much coordinators have taken, per unit
//   coming: pickups happening now (a collector has it or is on the way), oldest post first
export function donorBento(listings = [], now = Date.now(), soonMs = 2 * 60 * 60 * 1000) {
  const reservedByUnit = {}
  const coming = []
  let delivered = 0
  for (const post of listings) {
    if (post.reservedQuantity > 0) reservedByUnit[post.unit] = (reservedByUnit[post.unit] || 0) + post.reservedQuantity
    for (const r of post.reservations || []) {
      const pickup = r.pickup
      if (r.status === 'completed' || (pickup && pickup.status === 'delivered')) delivered += 1
      if (pickup && pickup.collector && ACTIVE.includes(pickup.status)) {
        coming.push({
          key: pickup._id, collector: pickup.collector.name, food: post.title, status: pickup.status,
          pickup, post, reservation: r,
        })
      }
    }
  }
  const left = (post) => new Date(post.pickupEnd).getTime() - now
  return {
    posts: listings.length,
    reservedByUnit,
    delivered,
    open: listings.filter((p) => OPEN_POST.includes(p.status)).length,
    full: listings.filter((p) => p.status === 'reserved').length,
    closed: listings.filter((p) => ['cancelled', 'expired'].includes(p.status)).length,
    endingSoon: listings.filter((p) => OPEN_POST.includes(p.status) && left(p) > 0 && left(p) <= soonMs).length,
    coming,
  }
}

// ---- Host ---------------------------------------------------------------------------------

// The numbers in the host's bento box. events: upcoming first (soonest first), then past,
// each with `when` ('upcoming' | 'past') and rsvpSummary, as MyEventsPage loads them.
export function hostBento(events = []) {
  const upcoming = events.filter((e) => e.when === 'upcoming' && e.status !== 'cancelled')
  const next = upcoming.find((e) => e.status === 'published') || upcoming[0] || null
  return {
    next,
    upcoming: upcoming.length,
    drafts: events.filter((e) => e.status === 'draft').length,
    completed: events.filter((e) => e.status === 'completed').length,
    attending: upcoming.reduce((sum, e) => sum + ((e.rsvpSummary && e.rsvpSummary.attending) || 0), 0),
    hasCompleted: events.some((e) => e.status === 'completed'),
  }
}

// "in 7 days", "tomorrow", "today", or '' for past dates. Counts Dhaka calendar days.
export function daysAway(date, now = Date.now()) {
  const toDay = (d) => Date.parse(`${dhakaDay(d)}T00:00:00Z`)
  const days = Math.round((toDay(date) - toDay(now)) / 86400000)
  if (days < 0) return ''
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  return `in ${days} days`
}

// ---- Pickup dashboard ---------------------------------------------------------------------

// The four stages a coordinator acts on, in the order the list shows them.
export const PICKUP_STAGES = [
  { key: 'needs', label: 'Needs a collector', hint: 'Choose who picks it up', statuses: ['pending'] },
  { key: 'assigned', label: 'Assigned', hint: 'Collector is heading to the donor', statuses: ['assigned'] },
  { key: 'moving', label: 'With a collector', hint: 'Picked up, coming to you', statuses: ['collected', 'in_transit'] },
  { key: 'done', label: 'Delivered', hint: 'Reached you', statuses: ['delivered'] },
]

// 'needs' | 'assigned' | 'moving' | 'done' | 'cancelled'
export function pickupStage(pickup) {
  const stage = PICKUP_STAGES.find((s) => s.statuses.includes(pickup.status))
  return stage ? stage.key : 'cancelled'
}

// The newest entry in a pickup's activity log, or null.
export function lastActivity(pickup) {
  const log = (pickup && pickup.activity) || []
  let latest = null
  for (const entry of log) {
    if (entry && entry.at && (!latest || new Date(entry.at) >= new Date(latest.at))) latest = entry
  }
  return latest
}
