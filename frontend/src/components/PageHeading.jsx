// The page title block from the coordinator mockups (Figma): a small green label, a big title,
// one line underneath, and optional buttons on the right.
export default function PageHeading({ eyebrow, title, subtitle, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{eyebrow}</p>}
        <h1 className="mt-1 text-2xl font-semibold text-gray-900 sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-600">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-3">{children}</div>}
    </div>
  )
}
