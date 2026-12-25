import { Bunting } from './Festive.jsx'
import { Kite, Lantern, Marigold, Sparkle } from './Stickers.jsx'
import { Polaroid } from './Photo.jsx'
import { PAGE_PHOTOS } from '../lib/photos.js'

// The centered card used by the login and register pages.
export default function AuthCard({ title, subtitle, children, footer }) {
  return (
    <main className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_28rem] lg:py-16">
      <section aria-hidden="true" className="festive-panel sheen relative hidden -rotate-1 overflow-hidden rounded-[22px] border-2 border-ink p-10 pt-14 text-white shadow-raised lg:flex lg:min-h-[34rem] lg:flex-col lg:justify-between">
        <Bunting count={18} className="absolute inset-x-0 top-0" />
        <Lantern className="swing pointer-events-none absolute top-0 right-16 w-12" colour="#ffa812" />
        <Lantern className="swing pointer-events-none absolute top-0 right-32 w-8 [animation-delay:-1.6s]" colour="#00a9a6" />
        <Polaroid
          srcs={PAGE_PHOTOS.login}
          className="float-late pointer-events-none absolute top-[6.5rem] right-5 z-[1] w-32 rotate-6 xl:w-36"
          fallback={<Kite className="float-late pointer-events-none absolute top-28 right-10 w-16" />}
        />
        <Marigold className="spin-slow pointer-events-none absolute -right-14 -bottom-14 w-48" />
        <Sparkle className="twinkle pointer-events-none absolute right-48 bottom-24 w-6" />
        <p className="eyebrow relative self-start bg-paper text-brand-700">Utshob · <span lang="bn">উৎসব</span></p>
        <div className="relative">
          <p className="font-display text-6xl leading-[1.02] [text-shadow:4px_4px_0_var(--color-ink)]">Celebrate.<br />Share.<br />Feed.</p>
          <p className="mt-6 inline-block -rotate-1 bg-marigold px-3 py-1.5 font-bold text-ink shadow-[3px_3px_0_var(--color-ink)]">Your whole celebration, in one place</p>
          <p className="mt-5 max-w-sm font-medium text-white">Plan your event, find vendors an admin has checked, and send the food that is left to an orphanage nearby.</p>
        </div>
        <ul className="relative flex flex-wrap gap-2 pr-28 text-xs font-bold">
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
