// The page title block from the coordinator mockups (Figma): a small green label, a big title,
// one line underneath, and optional buttons on the right.
export default function PageHeading({ eyebrow, title, subtitle, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="page-title mt-2">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-sm text-gray-600 sm:text-base">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 sm:gap-3">{children}</div>}
    </div>
  )
}
