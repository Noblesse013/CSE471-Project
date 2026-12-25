import { Bunting } from './Festive.jsx'

// The centered card used by the login and register pages.
export default function AuthCard({ title, subtitle, children, footer }) {
  return (
    <main className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_28rem] lg:py-16">
      <section aria-hidden="true" className="festive-panel sheen relative hidden -rotate-1 overflow-hidden rounded-[22px] border-2 border-ink p-10 pt-14 text-white shadow-raised lg:flex lg:min-h-[34rem] lg:flex-col lg:justify-between">
        <Bunting count={18} className="absolute inset-x-0 top-0" />
        <p className="eyebrow self-start bg-paper text-brand-700">Utshob · <span lang="bn">উৎসব</span></p>
        <div>
          <p className="font-display text-6xl leading-[1.02] [text-shadow:4px_4px_0_var(--color-ink)]">Celebrate.<br />Share.<br />Feed.</p>
          <p className="mt-6 inline-block -rotate-1 bg-marigold px-3 py-1.5 font-bold text-ink shadow-[3px_3px_0_var(--color-ink)]">Your whole celebration, in one place</p>
          <p className="mt-5 max-w-sm font-medium text-white">Plan your event, find vendors an admin has checked, and send the food that is left to an orphanage nearby.</p>
        </div>
        <ul className="flex flex-wrap gap-2 text-xs font-bold">
          {['Events and invitations', 'Checked vendors', 'Surplus food matching'].map((item, i) => (
            <li key={item} className={`rounded-[8px] border-2 border-ink px-3 py-1.5 text-ink shadow-[2px_2px_0_var(--color-ink)] ${['bg-turquoise', 'bg-marigold', 'bg-leaf-light'][i]}`}>{item}</li>
          ))}
        </ul>
      </section>
      <div className="mx-auto w-full max-w-md">
        <div className="card taped p-7 shadow-raised sm:p-9">
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="mt-2 text-sm text-gray-600">{subtitle}</p>}
          <div className="mt-7">{children}</div>
        </div>
        {footer && <p className="mt-5 text-center text-sm text-gray-600">{footer}</p>}
      </div>
    </main>
  )
}
