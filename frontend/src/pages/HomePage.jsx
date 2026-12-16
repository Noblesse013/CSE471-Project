import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { vendorSearchPath } from '../lib/vendorBrowse.js'
import './HomePage.css'

// Public landing page (#8). Anyone can open it, logged in or not.
// Photos are from Unsplash (free to use). Credits are in the footer.
//
// The hero card stays pinned while you scroll. The six steps of how extra food from an event
// reaches an orphanage sit on a ring; scrolling moves along the ring.
// On phones the steps are a simple list.

const INK = '#2b211c' // warm dark brown, used instead of pure black


// The six steps on the ring. "short" is the name on the ring; "facts" are the small chips under the text.
const STEPS = [
  {
    short: 'Event',
    label: 'STEP 1 · THE EVENT',
    title: '200 invited. 150 came.',
    text: "Rahim's sister's wedding. The food plan shrank as RSVPs came in, but there is still rice and curry for about fifty people.",
    facts: ['200 invited', '150 came', 'About 12 kg extra'],
  },
  {
    short: 'Share',
    label: 'STEP 2 · SHARE THE EXTRA FOOD',
    title: 'Two minutes to share',
    text: 'From the event page, Rahim taps "Share extra food". The dish, amount, halal tag, pickup place, and pickup time are filled in for him.',
    facts: ['Rice & beef curry', '12 kg', 'Halal', 'Pickup until 11:30 PM'],
  },
  {
    short: 'Request',
    label: 'STEP 3 · SOMEONE NEEDS IT',
    title: 'An orphanage asks for food',
    text: 'Hope Orphanage in Mirpur, checked and approved by an admin, has asked for halal food for 40 children by tomorrow morning.',
    facts: ['10 kg', 'Halal', '40 children', 'By 9:00 AM'],
  },
  {
    short: 'Match',
    label: 'STEP 4 · THE MATCH',
    title: 'Right food, nearby, in time',
    text: 'Utshob only suggests food that fits the diet, is close enough, and can be picked up before the deadline. Best matches come first.',
    facts: ['✓ Halal', '✓ 6.2 km away', '✓ Before the deadline', '✓ Enough food'],
  },
  {
    short: 'Reserve',
    label: 'STEP 5 · RESERVED',
    title: 'Never promised twice',
    text: 'The orphanage reserves 10 kg. Even if two groups tap at the same moment, nobody can take more food than there is.',
    facts: ['10 of 12 kg reserved', '2 kg still available'],
  },
  {
    short: 'Deliver',
    label: 'STEP 6 · DELIVERED',
    title: 'From the wedding hall to dinner',
    text: 'A collector picks it up that night, and the orphanage confirms it arrived. Nothing went to waste.',
    facts: ['Picked up 10:40 PM', 'Delivered 11:15 PM'],
  },
]

const WAYS = [
  {
    id: 'host',
    label: 'FOR HOSTS',
    title: 'Plan the feast, not the stress',
    text: 'Guest list, menu, budget, and who eats what, all in one place. When fewer guests come than planned, the food plan adjusts with you.',
    link: 'Host an event',
    photo: '/images/table-feast.jpg',
    alt: 'A family sharing a big meal around a wooden table, seen from above',
  },
  {
    id: 'vendor',
    label: 'FOR VENDORS',
    title: 'Caterers you can trust',
    text: 'Restaurants, caterers, venues, and event planners share their packages, prices, and free dates. Every one is checked by an admin first.',
    link: 'Join as a vendor',
    photo: '/images/catering-buffet.jpg',
    alt: 'A catering buffet with silver chafing dishes of food and white flowers',
  },
  {
    id: 'share',
    label: 'FOR DONORS & COORDINATORS',
    title: 'Good food, second chance',
    text: 'Extra food from events and kitchens is matched with orphanages and street outreach groups nearby, with the right diet and amount.',
    link: 'Share or request food',
    photo: '/images/volunteers-packing.jpg',
    alt: 'Volunteers in gloves packing boxed meals into bags',
  },
]

// "How it works", in three words.
const HOW = [
  { word: 'Celebrate.', text: 'Plan your event, invite guests, and find vendors an admin has checked.' },
  { word: 'Share.', text: 'Fewer guests than planned? Post the food that is left in two minutes.' },
  { word: 'Feed.', text: 'A verified orphanage or outreach group reserves it, and their collector delivers it.' },
]

// Questions people ask before they sign up. Every answer describes how the app works today.
const FAQ = [
  {
    q: 'What is Utshob?',
    a: 'One place to plan an event, find a caterer or venue you can trust, and send any extra food to an orphanage or street outreach group nearby.',
  },
  {
    q: 'How do I know a vendor is real?',
    a: 'Every vendor uploads business documents, such as a trade license and a food safety certificate. An admin checks them, and only approved vendors appear in search.',
  },
  {
    q: 'Who can collect the food I share?',
    a: 'Only orphanages and outreach groups that an admin has verified. They send collectors they added themselves, and you can see who is coming.',
  },
  {
    q: 'Is the shared food free?',
    a: 'Yes. Donors give it, and orphanages and outreach groups receive it without paying for the food.',
  },
  {
    q: 'Do I pay for Telegram updates?',
    a: 'Coordinators, collectors and donors get pickup updates on Telegram for free. Link Telegram from your account settings.',
  },
  {
    q: 'I run a restaurant, catering or venue business. How do I join?',
    a: 'Create a vendor account, add your business profile and packages, and upload your documents. You show up in search once an admin approves them.',
  },
]

const CREDITS = [
  { who: 'Luisa Brimble', url: 'https://unsplash.com/photos/people-eating-on-table-with-foods-aFzg83dvnAI' },
  { who: 'Saile Ilyas', url: 'https://unsplash.com/photos/buffet-table-with-silver-chafing-dishes-SiwrpBnxDww' },
  { who: 'Joel Muniz', url: 'https://unsplash.com/photos/people-packing-food-in-plastic-bags-qvzjG2pF4bE' },
]

// Adds "is-visible" the first time an element scrolls into view.
function Reveal({ as: Element = 'section', className = '', children, ...rest }) {
  const ref = useRef(null)
  useEffect(() => {
    const element = ref.current
    if (!element) return undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        element.classList.add('is-visible')
        observer.disconnect()
      }
    }, { threshold: 0.15 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return <Element ref={ref} className={`home-reveal ${className}`} {...rest}>{children}</Element>
}

// ---------- pieces of the hero ----------

function IntroText({ onStart }) {
  return (
    <div>
      <p className="text-xs font-bold tracking-[0.25em] text-[#b45309]">EVERY CELEBRATION, SHARED</p>
      <h1 className="mt-4 font-serif text-4xl font-bold leading-[1.1] text-[#2b211c] sm:text-5xl lg:text-6xl">
        Celebrate together.<br />Waste nothing.
      </h1>
      <p className="mt-5 max-w-md text-[#5c4d44]">
        Plan your event, book a caterer you can trust, and when there's extra food,
        send it to an orphanage nearby. One place for all of it.
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-5">
        <Link to="/register" className="rounded-full bg-[#2b211c] px-7 py-3.5 text-sm font-semibold text-[#fffdf9] shadow-[0_14px_30px_-10px_rgba(43,33,28,0.6)] transition-colors motion-safe:transition motion-safe:hover:-translate-y-0.5 hover:bg-black">
          Get started
        </Link>
        {onStart && (
          <button type="button" onClick={onStart} className="text-sm font-semibold text-[#2b211c] underline-offset-4 hover:underline">
            See where extra food goes ↓
          </button>
        )}
      </div>
    </div>
  )
}

function StepText({ step, headingLevel: Heading = 'h2' }) {
  return (
    <div>
      <p className="text-xs font-bold tracking-[0.25em] text-[#b45309]">{step.label}</p>
      <Heading className="mt-4 font-serif text-4xl font-bold leading-[1.1] text-[#2b211c] lg:text-5xl">{step.title}</Heading>
      <p className="mt-5 max-w-md text-[#5c4d44]">{step.text}</p>
      <ul className="mt-6 flex max-w-md flex-wrap gap-2">
        {step.facts.map((fact) => (
          <li key={fact} className="rounded-full border border-[#2b211c]/15 bg-[#f3ece2] px-3 py-1 text-xs font-semibold text-[#2b211c]">{fact}</li>
        ))}
      </ul>
    </div>
  )
}

// The middle of the ring: the current step's number and name in large text.
function RingCenter({ active }) {
  const step = STEPS[active - 1]
  return (
    <div className="absolute inset-[22%] flex flex-col items-center justify-center rounded-full text-center text-[#f5ede1]">
      <div key={active} className="home-fade">
        {active === 0 ? (
          <>
            <p className="font-serif text-6xl font-bold">6</p>
            <p className="mt-1 text-sm tracking-[0.2em] text-[#f5ede1]/70">STEPS</p>
          </>
        ) : (
          <>
            <p className="font-serif text-7xl font-bold">{active}</p>
            <p className="mt-1 text-sm font-semibold tracking-[0.2em] text-[#f5ede1]/80">{step.short.toUpperCase()}</p>
          </>
        )}
      </div>
    </div>
  )
}

// The six steps on a ring, with the current step shown in the middle.
// active: 0 = intro (nothing lit yet), 1..6 = the step being shown.
const RING = 44 // ring radius, in % of the box
const CIRCUMFERENCE = 2 * Math.PI * RING

function StepRing({ active, onPick }) {
  // How much of the ring is filled: from the top (step 1) round to the current step.
  const fill = Math.max(active - 1, 0) / STEPS.length
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]">
      {/* The ring, and the part of it already travelled */}
      <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={RING} fill="none" stroke="#f5ede1" strokeOpacity="0.18" strokeWidth="0.6" />
        <circle
          cx="50" cy="50" r={RING} fill="none" stroke="#f5ede1" strokeWidth="0.8" strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - fill)}
          className="home-ring-fill"
        />
      </svg>

      <RingCenter active={active} />

      {/* The six steps around the ring, starting at the top and going clockwise */}
      <ol>
        {STEPS.map((s, i) => {
          const n = i + 1
          const angle = (2 * Math.PI * i) / STEPS.length
          const state = n === active ? 'current' : n < active ? 'done' : 'todo'
          return (
            <li key={s.short} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${50 + RING * Math.sin(angle)}%`, top: `${50 - RING * Math.cos(angle)}%` }}>
              <button
                type="button"
                onClick={() => onPick(n)}
                aria-current={state === 'current' ? 'step' : undefined}
                className={`flex items-center gap-1.5 rounded-full py-1 pl-1 pr-3 text-xs font-semibold shadow-lg transition-colors duration-300 motion-safe:transition ${
                  state === 'current'
                    ? 'motion-safe:scale-110 bg-[#f5ede1] text-[#2b211c]'
                    : state === 'done'
                      ? 'bg-[#4a3a31] text-[#f5ede1]'
                      : 'bg-[#2b211c] text-[#f5ede1]/60 ring-1 ring-[#f5ede1]/20 hover:text-[#f5ede1]'
                }`}
              >
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] ${state === 'current' ? 'bg-[#b45309] text-white' : 'bg-[#f5ede1]/15'}`}>
                  {state === 'done' ? '✓' : n}
                </span>
                {s.short}
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// ---------- the hero: pinned while you scroll around the ring ----------

// The intro, then one scroll "stop" per step.
const STOPS = STEPS.length + 1

function ScrollStory() {
  const sectionRef = useRef(null)
  const [active, setActive] = useState(0)

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const section = sectionRef.current
      if (!section) return
      const travel = section.offsetHeight - window.innerHeight
      const progress = travel > 0 ? Math.min(Math.max(-section.getBoundingClientRect().top / travel, 0), 0.9999) : 0
      setActive(Math.floor(progress * STOPS))
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  // Clicking a step on the ring scrolls the page to that step.
  const goTo = useCallback((stop) => {
    const section = sectionRef.current
    if (!section) return
    const travel = section.offsetHeight - window.innerHeight
    const top = section.getBoundingClientRect().top + window.scrollY + (travel * (stop + 0.5)) / STOPS
    // Jump straight there when the visitor's device asks for less motion.
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top, behavior: reduceMotion ? 'instant' : 'smooth' })
  }, [])

  return (
    // The tall section gives the scroll room; the card inside stays pinned.
    <section ref={sectionRef} style={{ height: `${STOPS * 70 + 30}vh` }} className="relative" aria-label="Where extra food goes">
      <div className="sticky top-20 flex h-[calc(100vh-6rem)] max-h-[780px] min-h-[520px] flex-col overflow-hidden rounded-[2rem] bg-[#fffdf9] shadow-[0_30px_80px_-30px_rgba(43,33,28,0.35)]">
        {/* The dark curved shape on the right */}
        <svg className="pointer-events-none absolute right-0 top-0 h-full w-[55%]" viewBox="0 0 500 600" preserveAspectRatio="none" aria-hidden="true">
          <path d="M500 0 V600 H70 C20 520 50 440 100 390 C160 330 110 250 140 175 C170 100 250 85 295 55 C335 28 355 0 420 0 Z" fill={INK} />
        </svg>

        <div className="relative z-10 grid flex-1 grid-cols-2 items-center gap-8 px-10 pb-8">
          {/* Words on the left change with the step */}
          <div key={active} className="home-fade" aria-live="polite">
            {active === 0 ? <IntroText onStart={() => goTo(1)} /> : <StepText step={STEPS[active - 1]} />}
          </div>

          {/* The steps on a ring */}
          <StepRing active={active} onPick={goTo} />
        </div>

        <p className="relative z-10 px-10 pb-5 text-xs text-[#7a6a5f]">
          {active === 0 ? 'Scroll to follow the food, step by step' : `Step ${active} of ${STEPS.length}`}
        </p>
      </div>
    </section>
  )
}

// Phones: the same story as a simple numbered list, no pinning.
function MobileStory() {
  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-[2rem] bg-[#fffdf9] shadow-[0_30px_80px_-30px_rgba(43,33,28,0.35)]">
        <div className="px-6 py-10">
          <IntroText />
        </div>
      </section>
      <ol aria-label="Where extra food goes" className="space-y-4">
        {STEPS.map((s) => (
          <Reveal as="li" key={s.short} className="rounded-3xl bg-[#fffdf9] p-6 shadow-sm">
            <StepText step={s} headingLevel="h3" />
          </Reveal>
        ))}
      </ol>
    </div>
  )
}

// ---------- below the hero ----------

// The closing card: an invitation with one vendor search box and the sign-up button, so the page
// ends on one clear next step. The border is a simple alpona-like pattern.
function InviteSearch() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [error, setError] = useState('')

  function search(event) {
    event.preventDefault()
    const path = vendorSearchPath(text)
    if (!path) {
      setError('Type a vendor type or an area, for example "caterer in Gulshan".')
      return
    }
    navigate(path)
  }

  return (
    <Reveal aria-labelledby="invite-title" className="home-alpona rounded-[2rem] p-3 sm:p-4">
      <div className="rounded-[1.6rem] bg-[#fffdf9] px-6 py-12 text-center sm:px-12">
        <p className="text-xs font-bold tracking-[0.25em] text-[#b45309]">YOU'RE INVITED</p>
        <h2 id="invite-title" className="mx-auto mt-4 max-w-2xl font-serif text-3xl font-bold leading-tight text-[#2b211c] sm:text-4xl">
          Your next celebration can feed someone else too.
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-[#5c4d44]">Find a vendor for your event, then share what's left with people nearby.</p>
        <form onSubmit={search} noValidate className="mx-auto mt-8 flex max-w-2xl flex-col gap-3 sm:flex-row">
          <label htmlFor="home-search" className="sr-only">What are you looking for?</label>
          <input
            id="home-search"
            type="search"
            value={text}
            maxLength={100}
            onChange={(e) => { setText(e.target.value); setError('') }}
            placeholder="Venue, caterer or area…"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'home-search-error' : undefined}
            className="h-14 w-full rounded-full sm:flex-1 border border-[#2b211c]/20 bg-white px-6 text-[#2b211c] placeholder:text-[#7a6a5f] focus:border-[#b45309] focus:outline-none focus:ring-2 focus:ring-[#b45309]/30"
          />
          <button type="submit" className="h-14 rounded-full bg-[#2b211c] px-8 text-sm font-semibold text-[#fffdf9] transition-colors hover:bg-black">
            Search
          </button>
        </form>
        {error && <p id="home-search-error" role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm">
          {!user && (
            <Link to="/register" className="rounded-full bg-[#b45309] px-7 py-3.5 font-semibold text-white transition-colors motion-safe:transition motion-safe:hover:-translate-y-0.5 hover:bg-[#92400e]">
              Create your account
            </Link>
          )}
          <Link to="/vendors" className="font-semibold text-[#2b211c] underline decoration-[#b45309] decoration-2 underline-offset-4">
            Browse every vendor
          </Link>
        </div>
      </div>
    </Reveal>
  )
}

function HowItWorks() {
  return (
    <Reveal aria-labelledby="how-title" className="py-20">
      <p className="text-center text-xs font-bold tracking-[0.25em] text-[#b45309]">HOW IT WORKS</p>
      <h2 id="how-title" className="mt-3 text-center font-serif text-3xl font-bold text-[#2b211c] sm:text-4xl">Three steps, one celebration</h2>
      <ol className="mt-10 grid gap-5 md:grid-cols-3">
        {HOW.map((step, i) => (
          <li key={step.word} className={`rounded-[1.75rem] p-7 ${i === 1 ? 'bg-[#2b211c] text-[#f5ede1]' : 'bg-[#fffdf9] text-[#2b211c]'}`}>
            <span className={`font-serif text-5xl font-bold ${i === 1 ? 'text-[#f5c48a]' : 'text-[#b45309]'}`}>{i + 1}</span>
            <h3 className="mt-3 font-serif text-3xl font-bold">{step.word}</h3>
            <p className={`mt-2 ${i === 1 ? 'text-[#f5ede1]/85' : 'text-[#5c4d44]'}`}>{step.text}</p>
          </li>
        ))}
      </ol>
    </Reveal>
  )
}

function Faq() {
  return (
    <Reveal aria-labelledby="faq-title" className="mx-auto max-w-3xl pb-20">
      <p className="text-center text-xs font-bold tracking-[0.25em] text-[#b45309]">QUESTIONS</p>
      <h2 id="faq-title" className="mt-3 text-center font-serif text-3xl font-bold text-[#2b211c] sm:text-4xl">Before you start</h2>
      <div className="mt-8 space-y-3">
        {FAQ.map((item) => (
          <details key={item.q} className="home-faq group rounded-2xl bg-[#fffdf9] px-6 py-1 shadow-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold text-[#2b211c]">
              {item.q}
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f3ece2] text-lg leading-none transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="pb-5 text-[#5c4d44]">{item.a}</p>
          </details>
        ))}
      </div>
    </Reveal>
  )
}

// One row per way of using Utshob. Photo and words swap sides on every other row.
function WayRow({ way, flip }) {
  return (
    <Reveal as="article" className={`grid items-center gap-8 md:grid-cols-2 ${flip ? 'md:[&>*:first-child]:order-2' : ''}`}>
      <div className="home-photo aspect-[4/3] rounded-[1.75rem]">
        <img src={way.photo} alt={way.alt} loading="lazy" className="h-full w-full object-cover" />
      </div>
      <div className="md:px-6">
        <p className="text-xs font-bold tracking-[0.25em] text-[#b45309]">{way.label}</p>
        <h3 className="mt-3 font-serif text-3xl font-bold text-[#2b211c]">{way.title}</h3>
        <p className="mt-3 text-[#5c4d44]">{way.text}</p>
        <Link to="/register" className="mt-5 inline-block text-sm font-semibold text-[#2b211c] underline decoration-[#b45309] decoration-2 underline-offset-4 hover:decoration-[#2b211c]">
          {way.link} →
        </Link>
      </div>
    </Reveal>
  )
}

export default function HomePage() {
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#f3ece2] px-3 py-4 text-[#2b211c] sm:px-6">
      <div className="mx-auto max-w-6xl">
        <div className="hidden md:block"><ScrollStory /></div>
        <div className="md:hidden"><MobileStory /></div>

        <main>
          <HowItWorks />

          <section id="ways" aria-label="Ways to use Utshob" className="space-y-16 pb-20 md:space-y-24">
            {WAYS.map((way, i) => <WayRow key={way.id} way={way} flip={i % 2 === 1} />)}
          </section>

          <Faq />

          <InviteSearch />
        </main>

        <footer className="flex flex-col gap-2 py-8 text-xs text-[#7a6a5f] sm:flex-row sm:items-center sm:justify-between">
          <span>Utshob · CSE471 Group 08</span>
          <span>
            Photos on{' '}
            <a href="https://unsplash.com" className="underline">Unsplash</a> by{' '}
            {CREDITS.map((c, i) => (
              <span key={c.who}>
                <a href={c.url} className="underline">{c.who}</a>{i < CREDITS.length - 1 ? ', ' : ''}
              </span>
            ))}
          </span>
        </footer>
      </div>
    </div>
  )
}
