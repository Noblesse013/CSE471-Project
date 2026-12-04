import { SHIFT_LABELS } from '../lib/providers.js'
import { WEEKDAYS, addMonths, monthGrid, monthLabel } from '../lib/availability.js'

// One month of a vendor's availability (#18): green = free, grey = busy. Past days are faded.
// - calendar: the `calendar` list from GET /api/providers/:id/availability (free/busy per day)
// - blocked: { [date]: reason } of days the vendor blocked (owner only), shown with a mark
// - onDayClick(date): makes future days buttons (the vendor's page); leave it out to read only
// - minMonth / maxMonth: limit the month arrows ("YYYY-MM")
export default function MonthCalendar({ month, onMonthChange, minMonth, maxMonth, calendar, today, blocked = {}, onDayClick, savingDate, loading }) {
  const byDate = Object.fromEntries((calendar || []).map((d) => [d.date, d]))
  const arrow = 'rounded-md border border-gray-300 px-3 py-1 text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40'

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={arrow} onClick={() => onMonthChange(addMonths(month, -1))} disabled={Boolean(minMonth) && month <= minMonth} aria-label="Previous month">‹</button>
        <h3 className="font-medium text-gray-900" aria-live="polite">{monthLabel(month)}{loading && <span className="sr-only"> loading</span>}</h3>
        <button type="button" className={arrow} onClick={() => onMonthChange(addMonths(month, 1))} disabled={Boolean(maxMonth) && month >= maxMonth} aria-label="Next month">›</button>
      </div>

      <table className={`mt-3 w-full table-fixed border-separate border-spacing-1 text-sm ${loading && !calendar ? 'opacity-50' : ''}`}>
        <caption className="sr-only">{monthLabel(month)}: green days are free, grey days are busy.</caption>
        <thead>
          <tr>{WEEKDAYS.map((w) => <th key={w} scope="col" className="pb-1 text-xs font-medium text-gray-500">{w}</th>)}</tr>
        </thead>
        <tbody>
          {monthGrid(month).map((week) => (
            <tr key={week.find(Boolean)}>
              {week.map((date, i) => {
                if (!date) return <td key={`empty-${i}`} />
                const day = byDate[date]
                const past = Boolean(today) && date < today
                const isBlocked = date in blocked
                const free = day ? day.available : null
                const color = past || free === null
                  ? 'bg-white text-gray-300'
                  : free ? 'bg-emerald-100 text-emerald-900' : 'bg-gray-200 text-gray-600'
                const shifts = day && day.availableShifts.length ? day.availableShifts.map((s) => SHIFT_LABELS[s] || s).join(', ') : ''
                const status = past ? 'past' : free === null ? '' : free ? `free${shifts ? `: ${shifts}` : ''}` : isBlocked ? 'blocked' : 'busy'
                const title = [date, status, isBlocked && blocked[date] ? `“${blocked[date]}”` : ''].filter(Boolean).join(' · ')
                const content = (
                  <>
                    <span className="block">{Number(date.slice(8))}</span>
                    {isBlocked && !past && <span aria-hidden="true" className="block text-[0.65rem] leading-none">blocked</span>}
                    <span className="sr-only">{status}</span>
                  </>
                )
                const box = `flex h-12 w-full flex-col items-center justify-center rounded-md ${color} ${date === today ? 'ring-2 ring-emerald-600' : ''}`
                return (
                  <td key={date} className="p-0">
                    {onDayClick ? (
                      <button
                        type="button"
                        title={title}
                        aria-label={`${date}, ${status}${past ? '' : isBlocked ? '. Unblock' : '. Block'}`}
                        disabled={past || free === null || savingDate === date}
                        onClick={() => onDayClick(date)}
                        className={`${box} hover:ring-2 hover:ring-gray-400 disabled:cursor-not-allowed disabled:hover:ring-0 ${savingDate === date ? 'animate-pulse' : ''}`}
                      >
                        {content}
                      </button>
                    ) : (
                      <div title={title} className={box}>{content}</div>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-2 flex flex-wrap gap-4 text-xs text-gray-600">
        <span><span aria-hidden="true" className="mr-1 inline-block h-3 w-3 rounded bg-emerald-100 align-middle" />Free</span>
        <span><span aria-hidden="true" className="mr-1 inline-block h-3 w-3 rounded bg-gray-200 align-middle" />Busy</span>
        <span><span aria-hidden="true" className="mr-1 inline-block h-3 w-3 rounded border border-gray-200 bg-white align-middle" />Past</span>
      </p>
    </div>
  )
}
