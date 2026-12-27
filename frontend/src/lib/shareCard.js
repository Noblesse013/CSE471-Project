// The words on a donor's shareable impact picture (components/ImpactShareCard.jsx), from
// GET /api/impact/mine. `amount(value, unit)` formats a quantity ("57 kg").
export function shareCardLines(impact, amount) {
  if (!impact || !impact.summary || !(impact.summary.deliveries > 0)) return null
  const { summary, totals = [] } = impact
  const delivered = totals.filter((total) => total.delivered > 0)
  const [first, ...more] = delivered
  const facts = [
    { value: summary.deliveries, label: summary.deliveries === 1 ? 'delivery' : 'deliveries' },
    summary.organizations > 0 && {
      value: summary.organizations, label: summary.organizations === 1 ? 'home or group reached' : 'homes and groups reached',
    },
    summary.peopleServed > 0 && { value: summary.peopleServed, label: summary.peopleServed === 1 ? 'person fed on the street' : 'people fed on the street' },
  ].filter(Boolean)
  return {
    big: first ? amount(first.delivered, first.unit) : `${summary.deliveries}`,
    under: first ? 'of my surplus food found a home' : summary.deliveries === 1 ? 'delivery of my surplus food' : 'deliveries of my surplus food',
    more: more.length ? `and ${more.map((total) => amount(total.delivered, total.unit)).join(', ')}` : '',
    facts: first ? facts : facts.slice(1),
  }
}

// The file name for the picture: utshob-impact-2026-12.png
export function shareCardFileName(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `utshob-impact-${date.getFullYear()}-${month}.png`
}
