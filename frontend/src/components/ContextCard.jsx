// The right-hand "context" card from the coordinator mockups (Figma): a title, then label/value rows.
//   <ContextCard title="Request context" rows={[{ label: 'Status', value: <StatusBadge … /> }]}>extra</ContextCard>
export default function ContextCard({ title, rows = [], children }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      <dl className="mt-4 space-y-4">
        {rows.filter(Boolean).map((row) => (
          <div key={row.label}>
            <dt className="text-xs text-gray-500">{row.label}</dt>
            <dd className="mt-0.5 text-sm font-semibold text-gray-900">{row.value}</dd>
            {row.detail && <dd className="mt-0.5 text-xs text-gray-500">{row.detail}</dd>}
          </div>
        ))}
      </dl>
      {children && <div className="mt-4 space-y-3">{children}</div>}
    </section>
  )
}

// The green "good to know" and amber "watch out" boxes from the mockups.
export function NoteBox({ tone = 'green', title, children }) {
  const tones = {
    green: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    red: 'border-red-200 bg-red-50 text-red-800',
  }
  return (
    <div className={`rounded-lg border px-4 py-3 text-sm ${tones[tone]}`}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={title ? 'mt-1' : ''}>{children}</div>}
    </div>
  )
}
