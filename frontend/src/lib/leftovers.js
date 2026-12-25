// Guessing what is left after an event, so the host can share it in a tap (components/LeftoverHelper.jsx).
// It is only an estimate from the menu: how much was made, minus what the people who ate would
// have had. The host says how many ate, and checks the amounts before posting.

// How much of a dish was made: the food plan's amount, or one portion per expected guest.
export function plannedAmount(item, guestCount) {
  const planned = Number(item.plannedQuantity) || 0
  if (planned > 0) return planned
  return (Number(item.portionPerGuest) || 0) * (Number(guestCount) || 0)
}

// A starting guess for how many ate: the people who said yes or maybe, or else everyone invited.
export function likelyEaters(event) {
  const rsvp = event.rsvpSummary || {}
  const replied = (rsvp.attending || 0) + (rsvp.maybe || 0)
  return replied > 0 ? replied : Number(event.guestCount) || 0
}

// The top of the "how many ate" slider: a bit over the most the food was made for, at least 10.
export function eaterLimit(event) {
  const portions = (event.menu || []).map((item) => {
    const portion = Number(item.portionPerGuest) || 0
    return portion > 0 ? plannedAmount(item, event.guestCount) / portion : 0
  })
  const most = Math.max(Number(event.guestCount) || 0, likelyEaters(event), ...portions)
  return Math.max(10, Math.ceil((most * 1.2) / 10) * 10)
}

// Rounded down, so the post never promises more than there is: tenths for kg or litres, whole
// items otherwise. `takesDecimals(unit)` says which.
function roundDown(amount, decimals) {
  return decimals ? Math.floor(amount * 10 + 1e-9) / 10 : Math.floor(amount + 1e-9)
}

// What each dish probably has left when `ate` people ate, biggest share left first. `share` is
// how much of what was made is left (0 to 1), for the bars.
export function leftoverEstimate(event, ate, takesDecimals = () => true) {
  const eaters = Math.max(0, Number(ate) || 0)
  return (event.menu || [])
    .map((item) => {
      const made = plannedAmount(item, event.guestCount)
      const eaten = eaters * (Number(item.portionPerGuest) || 0)
      const left = Math.max(0, roundDown(made - eaten, takesDecimals(item.unit)))
      return {
        id: item._id || item.name,
        name: item.name,
        unit: item.unit,
        category: item.category || 'main',
        dietaryTags: item.dietaryTags || [],
        made,
        left,
        share: made > 0 ? Math.min(1, left / made) : 0,
      }
    })
    .sort((a, b) => b.share - a.share)
}

// The /food/new link that fills the form in with one dish from the event.
export function sharePath(eventId, dish, where = '') {
  const params = new URLSearchParams({ eventId, dish: dish.name })
  if (dish.left > 0) params.set('qty', String(dish.left))
  if (dish.unit) params.set('unit', dish.unit)
  if (dish.dietaryTags.length) params.set('tags', dish.dietaryTags.join(','))
  if (where) params.set('where', where)
  return `/food/new?${params}`
}

// The form values such a link fills in. Pickup starts at the next quarter hour and lasts three
// hours; everything stays editable.
export function prefillFrom(params, now = new Date()) {
  const dish = (params.get('dish') || '').trim().slice(0, 100)
  if (!dish) return null
  const quarter = 15 * 60 * 1000
  const start = new Date(Math.ceil(now.getTime() / quarter) * quarter)
  const end = new Date(start.getTime() + 3 * 60 * 60 * 1000)
  const qty = Number(params.get('qty'))
  return {
    title: dish,
    quantity: Number.isFinite(qty) && qty > 0 ? String(qty) : '',
    unit: params.get('unit') || 'kg',
    dietaryTags: (params.get('tags') || '').split(',').map((tag) => tag.trim()).filter(Boolean),
    address: (params.get('where') || '').trim().slice(0, 200),
    pickupStart: start,
    pickupEnd: end,
  }
}
