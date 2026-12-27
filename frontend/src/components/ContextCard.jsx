// The right-hand "context" card from the coordinator mockups (Figma): a title, then label/value rows.
//   <ContextCard title="Request context" rows={[{ label: 'Status', value: <StatusBadge … /> }]}>extra</ContextCard>
export default function ContextCard({ title, rows = [], children }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="section-title">{title}</h2>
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
    green: 'alert-success',
    amber: 'alert-warn',
    red: 'alert-error',
  }
  return (
    <div className={`alert ${tones[tone]}`}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={title ? 'mt-1' : ''}>{children}</div>}
    </div>
  )
}
