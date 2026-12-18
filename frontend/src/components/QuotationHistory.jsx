import { formatDhaka, formatTaka } from '../lib/events.js'
import { historyText } from '../lib/quotations.js'

// UI STYLE: every colour, font and spacing of the versions list and the history timeline.
const STYLES = {
  // UI STYLE: two columns (versions | history) on wider screens.
  layout: 'grid gap-6 md:grid-cols-2',
  // UI STYLE: small section headings ("Versions", "History").
  heading: 'text-sm font-semibold text-gray-800',
  // UI STYLE: the list of version cards and the gap between them.
  versionList: 'mt-2 space-y-2',
  // UI STYLE: one version card; the approved one is green.
  versionCard: 'rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm',
  approvedCard: 'rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm',
  versionTitle: 'font-medium text-gray-900',
  // UI STYLE: grey helper text (dates, "No quote yet").
  muted: 'text-xs text-gray-500',
  empty: 'mt-2 text-xs text-gray-500',
  // UI STYLE: body text of notes inside a version or history entry.
  body: 'mt-1 text-gray-700',
  // UI STYLE: the "included" chips under a version.
  chipList: 'mt-2 flex flex-wrap gap-1.5',
  chip: 'rounded-full bg-white px-2 py-0.5 text-xs text-gray-700 ring-1 ring-gray-200',
  // UI STYLE: the history timeline line, each entry and its green dot.
  timeline: 'mt-2 space-y-2 border-l-2 border-gray-200 pl-4 text-sm',
  timelineItem: 'relative',
  timelineDot: 'absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-emerald-600',
  entryText: 'text-gray-900',
  entryNote: 'text-gray-600',
}

// Every version the vendor sent (oldest first) and the full history of a quotation.
export default function QuotationHistory({ quotation }) {
  return (
    <div className={STYLES.layout}>
      <section>
        <h3 className={STYLES.heading}>Versions</h3>
        {quotation.revisions.length === 0 && <p className={STYLES.empty}>No quote yet.</p>}
        <ol className={STYLES.versionList}>
          {quotation.revisions.map((revision) => (
            <li key={revision.version} className={revision.version === quotation.approvedVersion ? STYLES.approvedCard : STYLES.versionCard}>
              <p className={STYLES.versionTitle}>
                Version {revision.version}: {formatTaka(revision.price)}
                {revision.version === quotation.approvedVersion && ' · approved'}
              </p>
              <p className={STYLES.muted}>Valid until {revision.validUntil}</p>
              {revision.requestNote && <p className={STYLES.body}>Asked for: “{revision.requestNote}”</p>}
              {revision.note && <p className={STYLES.body}>{revision.note}</p>}
              {revision.inclusions.length > 0 && (
                <ul className={STYLES.chipList} aria-label="Included">
                  {revision.inclusions.map((item) => <li key={item} className={STYLES.chip}>{item}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3 className={STYLES.heading}>History</h3>
        <ol className={STYLES.timeline}>
          {quotation.history.map((entry, index) => (
            <li key={`${entry.at}-${index}`} className={STYLES.timelineItem}>
              <span className={STYLES.timelineDot} aria-hidden="true" />
              <p className={STYLES.entryText}>{historyText(entry)}</p>
              {entry.note && <p className={STYLES.entryNote}>“{entry.note}”</p>}
              <p className={STYLES.muted}>{formatDhaka(entry.at, { dateStyle: 'medium', timeStyle: 'short' })}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
