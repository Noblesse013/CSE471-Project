import { useEffect, useState } from 'react'

// Which of the sections (by heading id) is in the reading band of the screen, for the
// "On this page" links. Returns the id, or null before any section has been reached.
// `ready`: pass false while the page is still loading, so the sections exist when they are looked up.
export function useActiveSection(ids, ready = true) {
  const [active, setActive] = useState(null)
  const key = ids.join('|')

  useEffect(() => {
    if (!ready || typeof IntersectionObserver === 'undefined') return undefined
    const visible = new Map()
    const idOf = new Map() // the observed section -> its heading's id
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) visible.set(idOf.get(entry.target), entry.isIntersecting)
      const first = key.split('|').find((id) => visible.get(id))
      if (first) setActive(first)
    }, { rootMargin: '-20% 0px -65% 0px' })
    for (const id of key.split('|')) {
      const heading = document.getElementById(id)
      if (!heading) continue
      const target = heading.closest('section') || heading
      idOf.set(target, id)
      observer.observe(target)
    }
    return () => observer.disconnect()
  }, [key, ready])

  return active
}
