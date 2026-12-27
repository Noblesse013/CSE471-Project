import { useState } from 'react'

// Photos that fall back gracefully (lib/photos.js lists them). `srcs` is one path or a list:
// when one fails to load the next is tried, and when none load, `fallback` (a drawing) is shown.
// Photos here are decoration, so alt is empty unless the photo itself says something.
//
//   <Photo srcs={…} className="h-40 w-full object-cover" fallback={<Sticker />} />
//   <Polaroid srcs={…} className="w-44 rotate-3" fallback={<Sticker />} />   framed and taped

export function Photo({ srcs, alt = '', className = '', fallback = null }) {
  const list = [].concat(srcs || []).filter(Boolean)
  const [failed, setFailed] = useState(0)
  if (failed >= list.length) return fallback
  return <img src={list[failed]} alt={alt} loading="lazy" decoding="async" onError={() => setFailed((n) => n + 1)} className={className} />
}

// A photo in a paper frame with a strip of tape, a little crooked, like one stuck on a poster.
export function Polaroid({ srcs, alt = '', className = '', aspect = 'aspect-[4/3]', fallback = null }) {
  const list = [].concat(srcs || []).filter(Boolean)
  const [failed, setFailed] = useState(0)
  if (failed >= list.length) return fallback
  return (
    <figure className={`taped rounded-[6px] border-2 border-ink bg-paper p-2 pb-3 shadow-raised ${className}`}>
      <img
        src={list[failed]}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailed((n) => n + 1)}
        className={`block w-full rounded-[3px] object-cover ${aspect}`}
      />
    </figure>
  )
}
