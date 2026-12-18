// Words for a collector's one-time setup link (#82, #140). The backend emails the link to the
// collector when email is set up and says so with `emailed`; the link is always returned as well,
// so the coordinator can copy it if the email didn't go out or didn't arrive.

// The link the screen shows: { path, emailed, name, email } from an add or New setup link answer.
export function setupLinkFrom(data, collector) {
  if (!data || !data.setupPath || !collector) return null
  return { path: data.setupPath, emailed: data.emailed === true, name: collector.name, email: collector.email }
}

// The short message after adding a collector.
export function addedNotice(link) {
  if (!link) return 'Collector added.'
  return link.emailed ? `Collector added. Setup link emailed to ${link.email}.` : 'Collector added.'
}

// The short message after New setup link.
export function newLinkNotice(link) {
  if (link && link.emailed) return `New setup link emailed to ${link.email}. The earlier link stops working.`
  return 'New setup link created. The earlier link stops working.'
}

// What the link box says: { tone, text }. Green when the email went out (copying is the fallback),
// amber when the coordinator has to send it themselves.
export function setupLinkNote(link) {
  if (!link) return null
  if (link.emailed) {
    return {
      tone: 'green',
      text: `We emailed this link to ${link.email}. If it doesn't arrive, copy it and send it to ${link.name} yourself.`,
    }
  }
  return { tone: 'amber', text: `We couldn't email the link. Copy it and send it to ${link.name} yourself.` }
}
