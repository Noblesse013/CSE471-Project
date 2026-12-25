import { TypeSticker } from './Stickers.jsx'
import { EVENT_THEMES, defaultThemeFor } from '../lib/eventThemes.js'

// A row of small banner previews, one per theme (lib/eventThemes.js). They are radio buttons, so
// arrow keys move between them. `value` is the theme shown now; the one that suits `eventType`
// is marked "Suggested".
//
//   <ThemePicker value="holud" eventType="wedding" onChange={(theme) => …} />
export default function ThemePicker({ value, eventType, onChange, disabled = false, name = 'theme', legend = 'Theme' }) {
  const suggested = eventType ? defaultThemeFor(eventType) : null
  return (
    <fieldset disabled={disabled}>
      <legend className="text-sm font-semibold text-ink">{legend}</legend>
      <div className="theme-picker mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {EVENT_THEMES.map((theme) => {
          const checked = value === theme.value
          return (
            <label key={theme.value} className="theme-swatch" data-checked={checked} style={{ '--type': theme.type, '--type-soft': theme.soft }}>
              <input type="radio" name={name} value={theme.value} checked={checked} onChange={() => onChange(theme.value)} className="sr-only" />
              <span aria-hidden="true" className="theme-swatch-preview">
                <TypeSticker name={theme.sticker} className="absolute -right-1 -bottom-2 w-10" />
                <span className="theme-swatch-bar" />
              </span>
              <span className="mt-2 flex items-center gap-1.5">
                <span className="text-sm font-bold text-ink">{theme.label}</span>
                {suggested === theme.value && <span className="rounded-full bg-butter px-1.5 py-px text-[10px] font-bold text-ink">Suggested</span>}
              </span>
              <span className="block text-xs leading-snug text-gray-600">{theme.blurb}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
