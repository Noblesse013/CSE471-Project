import { findFont, findPalette, formatDhaka } from '../lib/events.js'
import { findDesign } from '../lib/invitationDesigns.js'
import DesignedCard from './invitation/DesignedCard.jsx'

// One invitation, drawn in its template's style (#12). The guest's page (/invite/:token) and the
// host's live preview both use this, so the preview looks exactly like what guests will see.
//
// palette and font (#74) are ids from the app's own lists (lib/events.js); unknown ids or none keep
// the template's own colours and font. The colours come from that list, never from saved text.
// compact: a smaller card, for showing two designs side by side.
// A design from the illustrated collection (lib/invitationDesigns.js) is drawn by DesignedCard with
// its own colours and lettering, so palette and font don't apply to it.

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

export default function InvitationCard({
  template, title, eventDate, venue, division, message, coverImage, palette = null, font = null, compact = false, headingLevel = 1,
}) {
  const design = findDesign(template)
  if (design) {
    return (
      <DesignedCard
        design={design} title={title} eventDate={eventDate} venue={venue} division={division}
        message={message} coverImage={coverImage} compact={compact} headingLevel={headingLevel}
        className={compact ? 'mx-auto max-w-xs' : ''}
      />
    )
  }
  const style = STYLES[template] || STYLES.minimal
  const when = eventDate ? formatDhaka(eventDate) : 'Date to be set'
  const where = [venue, division].filter(Boolean).join(', ')
  const colours = findPalette(palette)
  const fontFamily = findFont(font)?.family
  const Heading = `h${headingLevel}`

  // A palette replaces the template's colours: the modern band is drawn in the heading colour with
  // background-coloured text, the same readable pair the other way round.
  const on = (styles) => (colours ? styles : undefined)
  const cardStyle = {
    ...(colours ? { background: colours.background, borderColor: colours.accent, color: colours.text } : {}),
    ...(fontFamily ? { fontFamily } : {}),
  }
  const titleClass = compact ? style.title.replace(/text-(2xl|3xl)/, 'text-xl') : style.title

  const heading = (
    <>
      {style.ornament && <p aria-hidden="true" className={`text-sm ${style.meta}`} style={on({ color: style.band ? colours?.background : colours?.accent })}>{style.ornament}</p>}
      <Heading className={titleClass} style={on({ color: style.band ? colours?.background : colours?.heading })}>{title || 'Your event title'}</Heading>
      <p className={`mt-2 ${style.meta}`} style={on({ color: style.band ? colours?.background : colours?.accent })}>{when}{where && ` · ${where}`}</p>
    </>
  )
  const pad = compact ? 'px-4' : 'px-6'

  return (
    <article className={`rounded-xl ${style.card} ${compact ? 'text-sm' : ''}`} style={cardStyle}>
      {coverImage && <img src={coverImage} alt="" className={`${compact ? 'max-h-32' : 'max-h-64'} w-full rounded-t-xl object-cover`} />}
      {style.band
        ? <header className={`${style.band} ${compact ? 'px-4! py-3!' : ''}`} style={on({ background: colours?.heading })}>{heading}</header>
        : <header className={`${pad} ${compact ? 'pt-4' : 'pt-6'}`}>{heading}</header>}
      <p className={`whitespace-pre-wrap ${pad} ${compact ? 'pb-4' : 'pb-6'} ${style.band ? 'pt-5' : 'pt-4'} ${style.message}`} style={on({ color: colours?.text })}>{message}</p>
    </article>
  )
}
