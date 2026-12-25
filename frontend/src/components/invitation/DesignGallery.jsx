import { useEffect, useRef, useState } from 'react'
import { INVITATION_TEMPLATES } from '../../lib/events.js'
import { DESIGNS, OCCASIONS, REVEALS, SIMPLE_TEMPLATES, designsFor, findDesign, occasionFor } from '../../lib/invitationDesigns.js'
import InvitationCard from '../InvitationCard.jsx'
import Reveal from './Reveal.jsx'

// The invitation editor's design collection: tabs by occasion, every design drawn with this
// event's own title, date and venue, and a Preview that plays the design's opening the way a
// guest will see it. `value` is the chosen template id; onChange(id) picks one.
export default function DesignGallery({ value, onChange, event, message }) {
  const [tab, setTab] = useState(() => {
    if (SIMPLE_TEMPLATES.includes(value)) return 'simple'
    const chosen = findDesign(value)
    return chosen ? chosen.occasion : occasionFor(event.eventType)
  })
  const [previewing, setPreviewing] = useState(null)
  const items = tab === 'simple'
    ? INVITATION_TEMPLATES.filter((t) => SIMPLE_TEMPLATES.includes(t.value))
    : designsFor(tab)
  const card = { title: event.title, eventDate: event.eventDate, venue: event.venue, division: event.division }

  return (
    <section aria-labelledby="gallery-heading" className="card overflow-hidden">
      <div className="border-b-2 border-ink bg-blush px-5 py-4 sm:px-6">
        <h2 id="gallery-heading" className="section-title">1. Choose a design</h2>
        <p className="mt-0.5 text-sm text-gray-800">
          {DESIGNS.length} illustrated designs that open like a real invitation, and four simple ones. Each shows your own event.
        </p>
      </div>

      <div className="flex gap-2 overflow-x-auto border-b-2 border-dashed border-ink/15 px-5 py-3 sm:px-6" role="group" aria-label="Designs for">
        {OCCASIONS.map((o) => {
          const count = o.value === 'simple' ? SIMPLE_TEMPLATES.length : designsFor(o.value).length
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={tab === o.value}
              onClick={() => setTab(o.value)}
              className={`shrink-0 rounded-full border-2 border-ink px-3.5 py-1.5 text-sm font-bold transition-colors ${tab === o.value ? 'bg-ink text-canvas' : 'bg-paper text-ink hover:bg-butter'}`}
            >
              {o.label} <span className="opacity-70">{count}</span>
            </button>
          )
        })}
      </div>

      <ul className="grid grid-cols-2 gap-x-4 gap-y-6 p-5 sm:grid-cols-3 sm:p-6 lg:grid-cols-4">
        {items.map((item) => {
          const design = findDesign(item.value)
          const chosen = value === item.value
          return (
            <li key={item.value} className="flex flex-col">
              <button
                type="button"
                onClick={() => onChange(item.value)}
                aria-pressed={chosen}
                aria-label={`Use the ${item.label} design`}
                className={`group relative block rounded-[20px] p-1 text-left transition-transform motion-safe:hover:-translate-y-1 ${chosen ? 'bg-brand-700' : 'bg-transparent'}`}
              >
                <InvitationCard template={item.value} {...card} message={design ? '' : message} compact headingLevel={3} />
                {chosen && (
                  <span className="absolute -top-2 -right-2 grid h-8 w-8 place-items-center rounded-full border-2 border-ink bg-leaf-light font-bold text-ink shadow-[2px_2px_0_var(--color-ink)]">✓</span>
                )}
              </button>
              <div className="mt-2 flex items-start justify-between gap-2 px-1">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink">{item.label}</p>
                  <p className="text-xs text-gray-600">{design ? REVEALS[design.reveal] : item.description}</p>
                </div>
                {design && (
                  <button type="button" onClick={() => setPreviewing(design)} className="btn btn-secondary btn-sm shrink-0" aria-label={`Preview the ${item.label} design and its opening`}>
                    ▶ Play
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {previewing && (
        <PreviewDialog
          design={previewing}
          card={card}
          message={message}
          chosen={value === previewing.value}
          onUse={() => { onChange(previewing.value); setPreviewing(null) }}
          onClose={() => setPreviewing(null)}
        />
      )}
    </section>
  )
}

// A full-screen preview of one design: its opening, then the card with the host's message.
export function PreviewDialog({ design, card, message, chosen, onUse, onClose }) {
  const ref = useRef(null)
  const [round, setRound] = useState(0)
  useEffect(() => {
    // Not closed on cleanup: in development React runs this twice, and closing it in between fired
    // onClose and shut the preview at once. Removing the dialog from the page ends it anyway.
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose() }}
      aria-labelledby="design-preview-title"
      className="m-auto max-h-[96vh] w-[min(30rem,94vw)] overflow-y-auto rounded-[22px] border-2 border-ink bg-canvas p-0 shadow-raised backdrop:bg-ink/70"
    >
      <div className="flex items-center justify-between gap-3 border-b-2 border-ink bg-butter px-4 py-3">
        <h2 id="design-preview-title" className="font-display text-base text-ink">{design.label}</h2>
        <button type="button" onClick={onClose} className="btn btn-secondary btn-sm">Close</button>
      </div>
      <div className="p-4">
        <Reveal key={round} design={design}>
          <InvitationCard template={design.value} {...card} message={message} headingLevel={3} />
        </Reveal>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setRound((n) => n + 1)} className="btn btn-secondary btn-sm">↻ Play the opening again</button>
          {onUse && (
            <button type="button" onClick={onUse} className="btn btn-primary btn-sm" disabled={chosen}>
              {chosen ? '✓ Chosen' : 'Use this design'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}
