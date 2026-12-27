import { useState } from 'react'
import { formatTaka, roundMoney } from '../lib/events.js'
import { formatQuantity } from '../lib/food.js'
import { COURSE_COLOURS, courseCosts, foodIconFor, freshness, milestones, potSizes } from '../lib/foodArt.js'
import { DOODLES } from './doodles.jsx'
import { FoodIcon, FoodPot, Steam } from './FoodArt.jsx'
import { Polaroid } from './Photo.jsx'
import { PAGE_PHOTOS } from '../lib/photos.js'

// The food pages' pictures. Each one sits next to the real numbers in words, so nothing is told
// by the picture alone.

// ---------- Leftover food posts ----------

// The dish in a sticker tile, steaming while it is still fresh to collect.
export function PostPicture({ post, now, className = '' }) {
  const fresh = freshness(post.pickupStart, post.pickupEnd, now)
  const live = ['open', 'partially_reserved'].includes(post.status)
  return (
    <div aria-hidden="true" className={`relative grid h-20 w-20 shrink-0 place-items-center rounded-[14px] border-2 border-ink bg-butter shadow-[2px_2px_0_var(--color-ink)] ${className}`}>
      {live && fresh.steam > 0 && <Steam wisps={fresh.steam} className="absolute -top-6 left-1/2 w-10 -translate-x-1/2" />}
      <FoodIcon name={foodIconFor(post.title)} className="w-14" />
    </div>
  )
}

// How much food is left: a handi that empties as coordinators reserve, and the amounts in words.
export function FoodLeft({ post, units }) {
  const left = post.quantity > 0 ? Math.max(0, post.remainingQuantity) / post.quantity : 0
  const amount = (value) => formatQuantity(value, post.unit, units)
  return (
    <div className="flex items-center gap-3">
      <FoodPot level={left} className="w-16 shrink-0" />
      <div className="min-w-0">
        <p className="font-display text-lg leading-tight text-ink">
          {post.remainingQuantity > 0 ? `${amount(post.remainingQuantity)} left` : 'All reserved'}
        </p>
        <p className="text-sm text-gray-700">
          <strong>{amount(post.reservedQuantity)}</strong> of {amount(post.quantity)} reserved
        </p>
      </div>
    </div>
  )
}

const RING = 2 * Math.PI * 22
const RING_COLOURS = { fresh: '#2f9a45', soon: '#c0105e', later: '#00a9a6', over: '#c9bfd0' }

// The pickup window as a ring that runs down, with the time left in words.
export function FreshnessTimer({ post, now }) {
  const live = ['open', 'partially_reserved'].includes(post.status)
  const fresh = freshness(post.pickupStart, post.pickupEnd, now)
  const label = live ? fresh.label : post.status === 'reserved' ? 'All of it is taken' : 'Pickup closed'
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 56 56" aria-hidden="true" className="h-14 w-14 shrink-0 -rotate-90">
        <circle cx="28" cy="28" r="22" fill="#fffdf7" stroke="#3a144e" strokeOpacity="0.15" strokeWidth="7" />
        <circle
          cx="28" cy="28" r="22" fill="none" strokeWidth="7" strokeLinecap="round"
          stroke={live ? RING_COLOURS[fresh.state] : RING_COLOURS.over}
          strokeDasharray={`${(live ? fresh.left : 0) * RING} ${RING}`}
          className="transition-[stroke-dasharray] duration-700"
        />
      </svg>
      <div className="min-w-0">
        <p className={`font-display text-lg leading-tight ${live && fresh.state === 'soon' ? 'text-brand-700' : 'text-ink'}`}>{label}</p>
        <p className="text-sm text-gray-600">
          {live && fresh.state === 'soon' ? 'Ending soon: collect it while it is fresh' : live && fresh.state === 'later' ? 'Not open for pickup yet' : live ? 'Fresh and ready to collect' : 'Nothing more to collect'}
        </p>
      </div>
    </div>
  )
}

// ---------- The donor's impact ----------

const PILE_MAX = 40

// One picture per delivery (or per few, for busy donors), each the dish that was delivered when
// it is known.
export function ImpactPile({ summary, recent = [] }) {
  const deliveries = summary ? summary.deliveries : 0
  if (!deliveries) return null
  const per = Math.ceil(deliveries / PILE_MAX)
  const count = Math.ceil(deliveries / per)
  const names = recent.map((row) => foodIconFor(row.foodName))
  return (
    <section aria-labelledby="pile-heading" className="card mt-8 overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-ink bg-butter px-5 py-4 sm:px-6">
        <h2 id="pile-heading" className="section-title">Food that found a home</h2>
        <p className="text-sm font-semibold text-gray-700">
          {deliveries} {deliveries === 1 ? 'delivery' : 'deliveries'} · each picture is {per === 1 ? 'one delivery' : `${per} deliveries`}
        </p>
      </div>
      <div className="flex items-start gap-6 px-5 py-5 sm:px-6">
        <ul aria-hidden="true" className="slap-in flex flex-1 flex-wrap content-start gap-2">
          {Array.from({ length: count }, (_, i) => (
            <li key={i} className="grid h-14 w-14 place-items-center rounded-full border-2 border-ink bg-paper shadow-[2px_2px_0_var(--color-ink)] pop-hover" style={{ rotate: `${((i * 37) % 13) - 6}deg` }}>
              <FoodIcon name={names[i] || 'handi'} className="w-10" />
            </li>
          ))}
        </ul>
        <div aria-hidden="true" className="mt-1 hidden w-52 shrink-0 md:block">
          <Polaroid srcs={PAGE_PHOTOS.impact} aspect="aspect-[16/9]" className="rotate-2" />
        </div>
      </div>
    </section>
  )
}

const STICKER_COLOURS = ['bg-marigold', 'bg-turquoise', 'bg-leaf-light', 'bg-blush', 'bg-butter']

// Milestone stickers: the ones earned, then the next in each series with how far there is to go.
export function MilestoneStickers({ summary, totals }) {
  const { earned, next } = milestones(summary, totals)
  if (!earned.length && !next.length) return null
  return (
    <section aria-labelledby="milestones-heading" className="mt-8">
      <h2 id="milestones-heading" className="section-title">Milestones</h2>
      <ul className="slap-in tilt mt-4 flex flex-wrap gap-4">
        {earned.map((m, i) => (
          <li key={m.key} className={`flex w-36 flex-col items-center gap-1 rounded-[18px] border-2 border-ink px-3 py-4 text-center shadow-[3px_3px_0_var(--color-ink)] ${STICKER_COLOURS[i % STICKER_COLOURS.length]}`}>
            <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-full border-2 border-ink bg-paper font-display text-xl text-brand-700">★</span>
            <span className="text-sm font-bold text-ink">{m.label}</span>
            <span className="text-xs font-bold text-ink">Earned</span>
          </li>
        ))}
        {next.map((m) => (
          <li key={m.key} className="no-tilt flex w-36 flex-col items-center gap-1 rounded-[18px] border-2 border-dashed border-ink/40 bg-paper/70 px-3 py-4 text-center">
            <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-full border-2 border-dashed border-ink/40 font-display text-xl text-ink/40">★</span>
            <span className="text-sm font-bold text-ink/80">{m.label}</span>
            <span className="mt-1 block h-2 w-full overflow-hidden rounded-full border-[1.5px] border-ink/40 bg-sand">
              <span className="bar-grow block h-full bg-marigold" style={{ width: `${(m.have / m.goal) * 100}%` }} />
            </span>
            <span className="text-xs text-gray-600">{m.goal - m.have} more to go</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---------- The event menu ----------

const KATORI_MAX = 6

// The menu on a thali: a bowl for each dish around the rice, and the dishes listed beside it.
// Pointing at a bowl or a name lights up the other.
export function MenuThali({ menu, unitLabel }) {
  const [active, setActive] = useState(null)
  const shown = menu.slice(0, KATORI_MAX)
  const more = menu.length - shown.length
  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start" onMouseLeave={() => setActive(null)}>
      <svg viewBox="-110 -110 220 220" aria-hidden="true" className="w-56 shrink-0 sm:w-60">
        <circle r="104" fill="#ffd05a" stroke="#3a144e" strokeWidth="3" />
        <circle r="92" fill="#ffe390" stroke="#3a144e" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="3 5" />
        <circle r="30" fill="#fffdf7" stroke="#3a144e" strokeWidth="2.5" />
        <text textAnchor="middle" dy="5" className="font-sans" fontWeight="800" fontSize="15" fill="#3a144e">{more > 0 ? `+${more}` : 'ভাত'}</text>
        {shown.map((dish, i) => {
          const angle = (i / shown.length) * Math.PI * 2 - Math.PI / 2
          const x = Math.cos(angle) * 64
          const y = Math.sin(angle) * 64
          const key = dish._id || dish.name
          const on = active === key
          return (
            <g key={key} transform={`translate(${x} ${y})`} onMouseEnter={() => setActive(key)} className="cursor-default">
              <circle r={on ? 27 : 24} fill={COURSE_COLOURS[dish.category] || COURSE_COLOURS.main} stroke="#3a144e" strokeWidth="2.5" className="transition-[r] duration-200" />
              <circle r="17" fill="#fffdf7" stroke="#3a144e" strokeWidth="1.5" />
              <g transform="translate(-13 -13) scale(0.54)" stroke="#3a144e" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
                {DOODLES[foodIconFor(dish.name)] || DOODLES.tiffin}
              </g>
            </g>
          )
        })}
      </svg>
      <ul className="grid w-full gap-1.5 text-sm">
        {menu.map((dish) => {
          const key = dish._id || dish.name
          return (
            <li
              key={key}
              onMouseEnter={() => setActive(key)}
              className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors ${active === key ? 'bg-butter ring-2 ring-ink' : ''}`}
            >
              <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full border-[1.5px] border-ink" style={{ backgroundColor: COURSE_COLOURS[dish.category] || COURSE_COLOURS.main }} />
              <span className="min-w-0 flex-1 truncate font-semibold text-ink">{dish.name}</span>
              <span className="shrink-0 tabular-nums text-gray-600">{dish.plannedQuantity} {unitLabel(dish.unit)}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// How much to cook: a handi per dish, filled against the biggest dish in the same unit.
export function MenuPots({ menu, unitLabel }) {
  return (
    <ul className="stagger flex gap-4 overflow-x-auto pb-2">
      {potSizes(menu).map(({ dish, size }) => (
        <li key={dish._id || dish.name} className="flex w-24 shrink-0 flex-col items-center text-center">
          {/* The key makes the pot fill again when the planned amount changes. */}
          <FoodPot key={dish.plannedQuantity} level={size} contents={COURSE_COLOURS[dish.category] || COURSE_COLOURS.main} className="w-20" />
          <span className="mt-1 font-display text-sm leading-tight text-ink">{dish.plannedQuantity} {unitLabel(dish.unit)}</span>
          <span className="line-clamp-2 text-xs text-gray-600">{dish.name}</span>
        </li>
      ))}
    </ul>
  )
}

// The food cost as one bar split by course, with a tile per course for the numbers. Nothing at
// all (not even the title) while the menu has no prices.
export function CourseBar({ menu, title }) {
  const [active, setActive] = useState(null)
  const courses = courseCosts(menu)
  const total = roundMoney(courses.reduce((sum, c) => sum + c.cost, 0))
  if (!total) return null
  return (
    <div onMouseLeave={() => setActive(null)}>
      {title && <h3 className="mb-2 text-sm font-bold text-ink">{title}</h3>}
      <div role="img" aria-label={courses.map((c) => `${c.label} ${formatTaka(c.cost)}`).join(', ')} className="flex h-5 gap-[2px] overflow-hidden rounded-[7px] border-2 border-ink bg-sand">
        {courses.map((c) => (
          <span
            key={c.category}
            onMouseEnter={() => setActive(c.category)}
            title={`${c.label}: ${formatTaka(c.cost)} (${Math.round(c.share * 100)}%)`}
            className={`bar-grow block h-full rounded-[4px] transition-opacity ${active && active !== c.category ? 'opacity-35' : ''}`}
            style={{ width: `${c.share * 100}%`, minWidth: '6px', backgroundColor: COURSE_COLOURS[c.category] }}
          />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {courses.map((c) => (
          <div
            key={c.category}
            onMouseEnter={() => setActive(c.category)}
            className={`rounded-xl px-3 py-2 transition-[background-color,box-shadow] ${active === c.category ? 'bg-butter ring-2 ring-ink' : 'bg-sand/70'}`}
          >
            <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: COURSE_COLOURS[c.category] }} />
              {c.label}
              <span className="ml-auto tabular-nums text-gray-500">{Math.round(c.share * 100)}%</span>
            </p>
            <p className="font-display text-base text-ink">{formatTaka(c.cost)}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
