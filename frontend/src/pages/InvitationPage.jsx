import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../lib/api.js'
import { celebrate } from '../lib/confetti.js'
import { useDietaryTags } from '../lib/dietaryTags.js'
import DietaryTagPicker from '../components/DietaryTagPicker.jsx'
import InvitationCard from '../components/InvitationCard.jsx'
import Reveal from '../components/invitation/Reveal.jsx'
import { calendarFile, findDesign, googleCalendarLink, mapLink } from '../lib/invitationDesigns.js'
import { createMusic } from '../lib/music.js'
import { Bunting } from '../components/Festive.jsx'
import { Countdown, PageLoading } from '../components/Motion.jsx'
import { Lantern, Marigold, Sparkle } from '../components/Stickers.jsx'
import { Photo } from '../components/Photo.jsx'
import { PAGE_PHOTOS } from '../lib/photos.js'
import { formatDhaka } from '../lib/events.js'
import { useNow } from '../lib/useNow.js'

export default function InvitationPage() {
  const { token } = useParams()
  const [invitation, setInvitation] = useState(null)
  const [error, setError] = useState(null)
  const [guestName, setGuestName] = useState('')
  const [contact, setContact] = useState('')
  const [response, setResponse] = useState('yes')
  const [partySize, setPartySize] = useState('1')
  const [dietary, setDietary] = useState([])
  const [custom, setCustom] = useState([])
  const [sent, setSent] = useState(false)
  const [saving, setSaving] = useState(false)
  const diets = useDietaryTags()
  const now = useNow()
  // A design from the collection opens with its animation first (components/invitation/Reveal.jsx).
  const [opened, setOpened] = useState(false)
  const [playing, setPlaying] = useState(false)
  const music = useRef(null)
  useEffect(() => () => { if (music.current) music.current.close() }, [])

  function toggleMusic() {
    if (!music.current) music.current = createMusic()
    if (!music.current) return
    if (playing) music.current.stop()
    else music.current.start()
    setPlaying(!playing)
  }

  function downloadCalendar() {
    const blob = new Blob([calendarFile(invitation)], { type: 'text/calendar' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'invitation.ics'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  useEffect(() => {
    let active = true
    api(`/api/invitations/${token}`).then(
      ({ data }) => active && setInvitation(data),
      (error) => active && setError(error),
    )
    return () => { active = false }
  }, [token])

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await api(`/api/invitations/${token}/rsvp`, {
        method: 'POST',
        body: { guestName, contact, response, partySize: Number(partySize), dietaryNeeds: dietary, customDietaryNeeds: custom },
      })
      setSent(true)
      if (response === 'yes') celebrate()
    } catch (error) {
      setError(error)
    } finally {
      setSaving(false)
    }
  }

  if (error && !invitation) {
    return (
      <main className="page-form text-center">
        <Lantern className="swing mx-auto w-16" />
        <h1 className="page-title mt-4">Invitation not found</h1>
        <p className="mt-2 text-gray-600">The link may be old: the host can send you a new one.</p>
      </main>
    )
  }
  if (!invitation) return <PageLoading width="page-form" />
  const upcoming = new Date(invitation.eventDate).getTime() > now
  const design = findDesign(invitation.template)
  const isOpen = !design || opened

  const card = (
      <InvitationCard
        template={invitation.template}
        title={invitation.title}
        eventDate={invitation.eventDate}
        venue={invitation.venue}
        division={invitation.division}
        message={invitation.message}
        coverImage={invitation.coverImage}
        palette={invitation.palette}
        font={invitation.font}
      />
  )

  return (
    <main className="page-form">
      {/* The same card as the host's preview, in the chosen design (#12). */}
      {design ? (
        <Reveal design={design} onOpened={() => { setOpened(true); celebrate() }} className="mx-auto max-w-md">
          {card}
        </Reveal>
      ) : card}

      {isOpen && (<>
      {invitation.status !== 'cancelled' && (
        <div className="rise mt-5 flex flex-wrap justify-center gap-2" style={{ '--i': 0 }}>
          {upcoming && (
            <>
              <a href={googleCalendarLink(invitation)} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">📅 Google Calendar</a>
              <button type="button" onClick={downloadCalendar} className="btn btn-secondary btn-sm">📲 Phone calendar</button>
            </>
          )}
          <a href={mapLink(invitation)} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">📍 Find the venue</a>
          {design && (
            <button type="button" onClick={toggleMusic} aria-pressed={playing} className="btn btn-secondary btn-sm">
              {playing ? '♪ Music on' : '♪ Play music'}
            </button>
          )}
        </div>
      )}

      {invitation.status === 'published' && upcoming && (
        <div className="rise relative isolate mt-6 flex flex-col items-center gap-3 py-4 text-center" style={{ '--i': 1 }}>
          {/* A faint alpona turning slowly behind the countdown. */}
          <Photo srcs={PAGE_PHOTOS.alpona} className="photo-alpona" />
          <p className="eyebrow">The celebration starts in</p>
          <Countdown to={invitation.eventDate} />
        </div>
      )}

      {invitation.status !== 'published' ? (
        <p className="card-muted mt-6 px-4 py-3 text-gray-700">
          {invitation.status === 'cancelled' ? 'This event was cancelled.'
            : invitation.status === 'completed' ? 'This event has already taken place.'
            : 'This invitation is not open for RSVPs yet.'}
        </p>
      ) : new Date(invitation.rsvpDeadline).getTime() <= now && !sent ? (
        // The server refuses late replies too; this just says so before the guest fills in the form.
        <p className="card-muted mt-6 px-4 py-3 text-gray-700">
          Replies closed on {formatDhaka(invitation.rsvpDeadline)}. Please contact the host directly.
        </p>
      ) : sent ? (
        <section role="status" className="card page-enter relative mt-6 overflow-hidden text-center">
          <Bunting count={16} className="border-t-0" />
          <div className="relative px-6 pt-4 pb-7">
            <Sparkle className="twinkle absolute top-4 left-6 w-6" />
            <Sparkle className="twinkle-late absolute top-10 right-8 w-4" colour="#00a9a6" />
            <Marigold className="spin-slow mx-auto w-20" />
            <p className="page-title mt-4 text-3xl sm:text-4xl">{THANKS[response].title}</p>
            <p className="mt-2 text-gray-700">{THANKS[response].text}</p>
            <p className="mt-3 text-sm text-gray-600">You can change your answer until {formatDhaka(invitation.rsvpDeadline)}.</p>
            <button type="button" onClick={() => setSent(false)} className="btn btn-secondary btn-sm mt-5">Change my answer</button>
          </div>
        </section>
      ) : (
        <form onSubmit={submit} className="card mt-6 space-y-5 p-6">
          <h2 className="section-title">Will you come?</h2>
          <p className="text-sm text-gray-600">
            Please reply by <strong>{formatDhaka(invitation.rsvpDeadline)}</strong>. Already replied? Send it again with the
            same email or phone number to change your answer.
          </p>
          <label className="block text-sm font-medium">Name<input required value={guestName} onChange={(e) => setGuestName(e.target.value)} className="input mt-1" /></label>
          <label className="block text-sm font-medium">Email or phone<input required value={contact} onChange={(e) => setContact(e.target.value)} className="input mt-1" /></label>
          <fieldset>
            <legend className="label">Your answer</legend>
            <div className="mt-2 grid grid-cols-3 gap-2 sm:gap-3">
              {ANSWERS.map((answer) => (
                <label key={answer.value} className="cursor-pointer">
                  <input
                    type="radio"
                    name="response"
                    value={answer.value}
                    checked={response === answer.value}
                    onChange={() => setResponse(answer.value)}
                    className="peer sr-only"
                  />
                  <span
                    className={`flex h-full flex-col items-center gap-1 rounded-[14px] border-2 border-ink/25 px-2 py-3 text-center transition-[rotate,translate,box-shadow,border-color,opacity] duration-200 hover:border-ink peer-checked:-translate-y-1 peer-checked:border-ink peer-checked:shadow-raised peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-marigold ${answer.className}`}
                  >
                    <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-full border-2 border-ink bg-paper font-display text-lg">{answer.mark}</span>
                    <span className="font-display text-sm text-ink sm:text-base">{answer.label}</span>
                    <span className="hidden text-xs text-ink/80 sm:block">{answer.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="party-size" className="label">People (including you)</label>
            <div className="mt-1 flex items-center gap-2">
              <button type="button" aria-label="One person fewer" disabled={Number(partySize) <= 1} onClick={() => setPartySize(String(Math.max(1, Number(partySize) - 1)))} className="btn btn-secondary h-11 w-11 px-0 text-lg">−</button>
              <input id="party-size" type="number" min="1" max="10" value={partySize} onChange={(e) => setPartySize(e.target.value)} className="input w-20 text-center font-display text-lg" />
              <button type="button" aria-label="One person more" disabled={Number(partySize) >= 10} onClick={() => setPartySize(String(Math.min(10, Number(partySize) + 1)))} className="btn btn-secondary h-11 w-11 px-0 text-lg">+</button>
            </div>
          </div>
          <DietaryTagPicker legend="Dietary needs" tags={diets.tags} loadError={diets.error} selected={dietary} onSelectedChange={setDietary} custom={custom} onCustomChange={setCustom} />
          {error && <p role="alert" className="text-sm text-red-700">{error.message}</p>}
          <button disabled={saving} className="btn btn-primary btn-lg btn-block">{saving ? 'Sending…' : 'Send my reply'}</button>
        </form>
      )}
      </>)}
    </main>
  )
}

// The three answers, as big stickers to tap. `value` is what the API takes.
const ANSWERS = [
  { value: 'yes', label: 'Yes!', hint: 'I’ll be there', mark: '✓', className: 'bg-leaf-light peer-checked:-rotate-2' },
  { value: 'maybe', label: 'Maybe', hint: 'Not sure yet', mark: '?', className: 'bg-butter peer-checked:rotate-1' },
  { value: 'no', label: 'Can’t', hint: 'Sorry, I can’t come', mark: '✕', className: 'bg-blush peer-checked:rotate-2' },
]

const THANKS = {
  yes: { title: 'See you there!', text: 'Your reply is with the host. Get ready to celebrate.' },
  maybe: { title: 'Thanks for letting us know', text: 'The host has your maybe. Reply again when you know for sure.' },
  no: { title: 'We’ll miss you', text: 'The host knows you can’t come. Thank you for replying.' },
}
