import { setLanguage, useLanguage } from '../i18n/language.js'

const OPTIONS = [
  { id: 'en', label: 'EN', name: 'English', lang: 'en' },
  { id: 'bn', label: 'বাংলা', name: 'বাংলা (Bangla)', lang: 'bn' },
]

// The English / বাংলা switch in the navbar. It is never translated itself, so each half always
// reads in its own language and anyone can find their way back.
export default function LanguageSwitch({ className = '' }) {
  const language = useLanguage()
  return (
    <div
      translate="no"
      role="group"
      aria-label="Language / ভাষা"
      className={`inline-flex shrink-0 items-center rounded-full border-2 border-ink bg-paper p-0.5 shadow-[0_2px_0_var(--color-ink)] ${className}`}
    >
      {OPTIONS.map((option) => {
        const active = language === option.id
        return (
          <button
            key={option.id}
            type="button"
            lang={option.lang}
            aria-pressed={active}
            title={option.name}
            onClick={() => setLanguage(option.id)}
            className={`rounded-full px-2.5 py-0.5 text-xs leading-5 font-extrabold transition-colors ${
              active ? 'bg-ink text-canvas' : 'text-ink hover:bg-butter'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
