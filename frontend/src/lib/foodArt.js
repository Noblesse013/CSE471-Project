// The numbers behind the food pictures (components/FoodArt.jsx and the food pages). Pure, so
// node --test can check them.
import { MENU_CATEGORIES, roundMoney } from './events.js'
import { PICKUP_SOON_MS, timeLeftLabel } from './food.js'

// ---------- Which picture fits a dish ----------

// Words in a dish's name (English or Bangla in Latin letters) -> the doodle that shows it.
const DISH_WORDS = [
  ['jilapi', ['jilapi', 'jalebi', 'jilebi']],
  ['roshogolla', ['mishti', 'roshogolla', 'rasgulla', 'rosogolla', 'sweet', 'chomchom', 'sandesh', 'doi', 'firni', 'payesh', 'kheer', 'dessert', 'halwa', 'misti']],
  ['pitha', ['pitha', 'cake', 'bread', 'roti', 'paratha', 'porota', 'naan', 'luchi', 'snack', 'samosa', 'shingara', 'singara', 'puri', 'biscuit', 'chop']],
  ['cha', ['tea', 'cha', 'chai', 'coffee', 'borhani', 'lassi', 'juice', 'drink', 'sharbat', 'shorbot', 'milk', 'water']],
  ['ilish', ['fish', 'ilish', 'hilsa', 'mach', 'maach', 'prawn', 'chingri', 'rui', 'shutki']],
  ['mango', ['mango', 'aam', 'fruit', 'banana', 'kola', 'apple', 'orange', 'guava', 'jackfruit', 'kathal', 'litchi']],
  ['bananaLeaf', ['salad', 'vegetable', 'veg', 'sabzi', 'shobji', 'bhaji', 'bhorta', 'shak', 'dal', 'daal', 'lentil']],
  ['handi', ['biryani', 'biriyani', 'kacchi', 'kachchi', 'tehari', 'khichuri', 'khichdi', 'polao', 'pulao', 'pilaf', 'rice', 'bhat', 'curry', 'korma', 'rezala', 'roast', 'chicken', 'murgi', 'mutton', 'beef', 'goru', 'khashi', 'haleem', 'kebab', 'meat', 'egg', 'dim', 'bhuna']],
]

// "Mutton kacchi biryani" -> 'handi'. Anything unknown is a tiffin carrier: food on its way.
export function foodIconFor(name) {
  const words = String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean)
  for (const [icon, keys] of DISH_WORDS) {
    if (words.some((word) => keys.includes(word) || (word.length > 4 && keys.some((key) => key.length > 4 && word.startsWith(key))))) return icon
  }
  return 'tiffin'
}

// ---------- How fresh a food post is ----------

// Where a post's pickup window stands at `now`:
//   { state: 'later' | 'fresh' | 'soon' | 'over', left: 0..1 of the window still to go, label, steam: 0..3 }
// `steam` is how many wisps rise from the dish: three while there is plenty of time, fewer as the
// window closes, none once it is over.
export function freshness(start, end, now) {
  const from = new Date(start).getTime()
  const to = new Date(end).getTime()
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return { state: 'over', left: 0, label: 'No pickup time', steam: 0 }
  if (now < from) return { state: 'later', left: 1, label: `Pickup opens in ${timeLeftLabel(from - now)}`, steam: 3 }
  if (now >= to) return { state: 'over', left: 0, label: 'Pickup time is over', steam: 0 }
  const remaining = to - now
  const left = remaining / (to - from)
  const soon = remaining <= PICKUP_SOON_MS
  return {
    state: soon ? 'soon' : 'fresh',
    left,
    label: `${timeLeftLabel(remaining)} left to collect`,
    steam: soon ? 1 : Math.max(2, Math.ceil(left * 3)),
  }
}

// ---------- Milestones on the donor's impact page ----------

const SERIES = [
  { key: 'deliveries', goals: [[1, 'First delivery'], [5, 'Five deliveries'], [10, 'Ten deliveries'], [25, '25 deliveries'], [50, '50 deliveries']] },
  { key: 'organizations', goals: [[1, 'First home reached'], [3, 'Three homes reached'], [10, 'Ten homes reached']] },
  { key: 'peopleServed', goals: [[50, '50 people fed on the street'], [200, '200 people fed on the street']] },
]

// The stickers a donor has earned, and the next one in each series with how close they are:
// { earned: [{ key, label }], next: [{ key, label, have, goal }] }. Only real counts are used.
export function milestones(summary, totals = []) {
  const earned = []
  const next = []
  if (!summary) return { earned, next }
  for (const series of SERIES) {
    const have = Number(summary[series.key]) || 0
    for (const [goal, label] of series.goals) {
      if (have >= goal) earned.push({ key: `${series.key}-${goal}`, label })
      else {
        // Street counts only matter to donors whose food went to street outreach.
        if (series.key !== 'peopleServed' || have > 0) next.push({ key: `${series.key}-${goal}`, label, have, goal })
        break
      }
    }
  }
  if ((summary.deliveries || 0) >= 3 && totals.length > 0 && totals.every((total) => !total.wasted)) {
    earned.push({ key: 'no-waste', label: 'Nothing thrown away' })
  }
  return { earned, next }
}

// ---------- The menu as pots and courses ----------

// One colour per course, the same everywhere (checked for colour-blind readers; every colour also
// has its name written next to it).
export const COURSE_COLOURS = { main: '#c0105e', side: '#f09a00', dessert: '#009a97', drink: '#7d4bc4', snack: '#4f9a2e' }

// One pot per dish: how big to draw it (0.45..1) against the biggest dish counted in the same unit.
export function potSizes(menu = []) {
  const biggest = {}
  for (const dish of menu) biggest[dish.unit] = Math.max(biggest[dish.unit] || 0, Number(dish.plannedQuantity) || 0)
  return menu.map((dish) => {
    const most = biggest[dish.unit]
    const share = most > 0 ? (Number(dish.plannedQuantity) || 0) / most : 0
    return { dish, size: Math.round((0.45 + 0.55 * share) * 100) / 100 }
  })
}

// The food cost split by course, in the menu's course order, leaving out courses with no dishes:
// [{ category, label, cost, share (0..1), dishes }].
export function courseCosts(menu = []) {
  const total = menu.reduce((sum, dish) => sum + (Number(dish.plannedQuantity) || 0) * (Number(dish.unitPrice) || 0), 0)
  return MENU_CATEGORIES
    .map(({ value, label }) => {
      const dishes = menu.filter((dish) => (dish.category || 'main') === value)
      const cost = roundMoney(dishes.reduce((sum, dish) => sum + (Number(dish.plannedQuantity) || 0) * (Number(dish.unitPrice) || 0), 0))
      return { category: value, label, cost, share: total > 0 ? cost / total : 0, dishes: dishes.length }
    })
    .filter((course) => course.dishes > 0)
}
