// The centered card used by the login and register pages.
export default function AuthCard({ title, subtitle, children, footer }) {
  return (
    <main className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_28rem] lg:py-16">
      <section aria-hidden="true" className="festive-panel relative hidden overflow-hidden rounded-[2rem] p-10 text-white shadow-raised lg:flex lg:min-h-[34rem] lg:flex-col lg:justify-between">
        <p className="text-sm font-semibold tracking-[0.14em] text-brand-100 uppercase">Utshob · <span lang="bn">উৎসব</span></p>
        <div>
          <p className="font-serif text-5xl leading-[1.1] font-bold">Celebrate.<br />Share.<br />Feed.</p>
          <p className="mt-5 max-w-sm text-brand-50">Plan your event, find vendors an admin has checked, and send the food that is left to an orphanage nearby.</p>
        </div>
        <ul className="flex flex-wrap gap-2 text-xs font-semibold">
          {['Events and invitations', 'Checked vendors', 'Surplus food matching'].map((item) => (
            <li key={item} className="rounded-full bg-white/15 px-3 py-1.5 ring-1 ring-white/25 ring-inset">{item}</li>
          ))}
        </ul>
      </section>
      <div className="mx-auto w-full max-w-md">
        <div className="card p-7 sm:p-9">
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="mt-2 text-sm text-gray-600">{subtitle}</p>}
          <div className="mt-7">{children}</div>
        </div>
        {footer && <p className="mt-5 text-center text-sm text-gray-600">{footer}</p>}
      </div>
    </main>
  )
}
