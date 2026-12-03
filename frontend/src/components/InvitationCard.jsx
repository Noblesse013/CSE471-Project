import { formatDhaka } from '../lib/events.js'

// One invitation, drawn in its template's style (#12). The guest's page (/invite/:token) and the
// host's live preview both use this, so the preview looks exactly like what guests will see.

const STYLES = {
  classic: {
    card: 'border-4 border-double border-amber-500 bg-amber-50/40 text-center font-serif',
    title: 'text-3xl text-amber-950',
    meta: 'text-amber-900',
    message: 'text-gray-800',
    ornament: '✦',
  },
  floral: {
    card: 'border-2 border-rose-200 bg-gradient-to-b from-rose-50 to-white text-center',
    title: 'text-3xl font-semibold text-rose-800',
    meta: 'text-rose-700',
    message: 'text-gray-800',
    ornament: '❀ ❀ ❀',
  },
  modern: {
    card: 'overflow-hidden border border-gray-900 bg-white',
    band: 'bg-gray-900 px-6 py-5',
    title: 'text-3xl font-bold tracking-tight text-white',
    meta: 'text-gray-300',
    message: 'text-gray-800',
  },
  minimal: {
    card: 'border border-gray-200 bg-white',
    title: 'text-2xl font-semibold text-gray-900',
    meta: 'text-gray-600',
    message: 'text-gray-800',
  },
}

export default function InvitationCard({ template, title, eventDate, venue, division, message, coverImage }) {
  const style = STYLES[template] || STYLES.minimal
  const when = eventDate ? formatDhaka(eventDate) : 'Date to be set'
  const where = [venue, division].filter(Boolean).join(', ')

  const heading = (
    <>
      {style.ornament && <p aria-hidden="true" className={`text-sm ${style.meta}`}>{style.ornament}</p>}
      <h1 className={style.title}>{title || 'Your event title'}</h1>
      <p className={`mt-2 ${style.meta}`}>{when}{where && ` · ${where}`}</p>
    </>
  )

  return (
    <article className={`rounded-xl ${style.card}`}>
      {coverImage && <img src={coverImage} alt="" className="max-h-64 w-full rounded-t-xl object-cover" />}
      {style.band ? <header className={style.band}>{heading}</header> : <header className="px-6 pt-6">{heading}</header>}
      <p className={`whitespace-pre-wrap px-6 pb-6 ${style.band ? 'pt-5' : 'pt-4'} ${style.message}`}>{message}</p>
    </article>
  )
}
