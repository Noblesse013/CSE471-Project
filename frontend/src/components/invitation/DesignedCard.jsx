import { formatDhaka, placeOf } from '../../lib/events.js'
import { DESIGN_FONTS } from '../../lib/invitationDesigns.js'
import { DesignLayers, Divider } from './DesignArt.jsx'

// One invitation in a design from the collection (lib/invitationDesigns.js): the design's art
// around the event's own words. It is a size container, so the lettering scales with the card and
// the same card works as a gallery thumbnail and on the guest's page.
// compact: the message is cut to three lines (gallery thumbnails).

const INVITE_LINES = {
  wedding: 'You are cordially invited to',
  birthday: 'You are invited to',
  anniversary: 'Join us to celebrate',
  religious: 'You are warmly invited to',
  community: 'Come and join us for',
  corporate: 'The pleasure of your company is requested at',
}

export default function DesignedCard({
  design, title, eventDate, venue, division, message, coverImage, compact = false, headingLevel = 1, className = '',
}) {
  const c = design.colours
  const when = eventDate ? formatDhaka(eventDate) : 'Date to be set'
  const where = placeOf({ venue, division })
  const Heading = `h${headingLevel}`
  const display = design.font === 'display'

  return (
    <article
      className={`relative aspect-[4/5] rounded-[18px] border-[3px] [container-type:inline-size] ${className}`}
      style={{ background: c.bg, color: c.ink, borderColor: c.accent }}
    >
      {/* The art is clipped to the card; the card itself grows when the words need more room. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[15px]"><DesignLayers design={design} /></div>

      <div className={`relative flex flex-col items-center px-[13%] pt-[31%] text-center ${design.tallFoot ? 'pb-[40%]' : 'pb-[30%]'}`} style={{ fontFamily: DESIGN_FONTS[design.font] }}>
        <p lang="bn" className="font-sans text-[7cqw] leading-tight font-bold" style={{ color: c.accent }}>{design.bangla}</p>
        <p className="mt-[1.5cqw] text-[3.3cqw] tracking-[0.12em] uppercase opacity-90">{INVITE_LINES[design.occasion]}</p>
        {coverImage && (
          <img src={coverImage} alt="" className="mt-[3cqw] aspect-square w-[34cqw] rounded-full border-[0.9cqw] object-cover" style={{ borderColor: c.accent }} />
        )}
        <Heading className={`mt-[2.5cqw] leading-[1.08] break-words ${display ? 'text-[7.2cqw]' : 'text-[8.6cqw] font-bold'}`} style={{ color: c.ink, fontFamily: DESIGN_FONTS[design.font], textShadow: 'none' }}>
          {title || 'Your event title'}
        </Heading>
        <Divider colour={c.accent} className="mt-[2.5cqw] w-[38cqw]" />
        <p className="mt-[2.2cqw] text-[4.3cqw] leading-snug font-bold" style={{ color: c.accent }}>{when}</p>
        {where && <p className="mt-[0.8cqw] text-[3.9cqw] leading-snug">{where}</p>}
        {message && (
          <p className={`mt-[3.5cqw] text-[3.7cqw] leading-relaxed whitespace-pre-wrap opacity-95 ${compact ? 'line-clamp-3' : ''}`}>{message}</p>
        )}
      </div>
    </article>
  )
}
