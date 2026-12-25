// Turns the app's English wording into Bangla, one piece of text at a time.
//
// The dictionary (src/i18n/bn/) is keyed by the English exactly as the code writes it. A key may
// hold numbered gaps for the parts the code fills in, such as "{0} guests are coming", and the
// Bangla puts them where Bangla grammar wants them: "{0} জন অতিথি আসছেন". What fills a gap is
// translated too when the dictionary knows it (a status, a role), and numbers get Bangla digits.
// Text the dictionary doesn't know, such as a host's own event name, is left as it is.

const BN_DIGITS = '০১২৩৪৫৬৭৮৯'

// ASCII digits become Bangla digits: "৳12,500" reads "৳১২,৫০০".
export const toBanglaDigits = (text) => text.replace(/[0-9]/g, (digit) => BN_DIGITS[digit])

// Dates and times come from the browser's English formatter ("Sat, 14 Mar 2026, 7:30 pm"), so
// their words are swapped here, but only when every word in the text is a date word.
const DATE_WORDS = {
  january: 'জানুয়ারি', february: 'ফেব্রুয়ারি', march: 'মার্চ', april: 'এপ্রিল', may: 'মে', june: 'জুন',
  july: 'জুলাই', august: 'আগস্ট', september: 'সেপ্টেম্বর', october: 'অক্টোবর', november: 'নভেম্বর', december: 'ডিসেম্বর',
  jan: 'জানু', feb: 'ফেব্রু', mar: 'মার্চ', apr: 'এপ্রিল', jun: 'জুন', jul: 'জুলাই', aug: 'আগস্ট',
  sep: 'সেপ্টে', sept: 'সেপ্টে', oct: 'অক্টো', nov: 'নভে', dec: 'ডিসে',
  saturday: 'শনিবার', sunday: 'রবিবার', monday: 'সোমবার', tuesday: 'মঙ্গলবার', wednesday: 'বুধবার',
  thursday: 'বৃহস্পতিবার', friday: 'শুক্রবার',
  sat: 'শনি', sun: 'রবি', mon: 'সোম', tue: 'মঙ্গল', tues: 'মঙ্গল', wed: 'বুধ', thu: 'বৃহস্পতি', thur: 'বৃহস্পতি', thurs: 'বৃহস্পতি', fri: 'শুক্র',
  am: 'পূর্বাহ্ণ', pm: 'অপরাহ্ণ', at: '', to: 'থেকে', today: 'আজ', tomorrow: 'আগামীকাল', yesterday: 'গতকাল',
}

// Numbers, money and times with no words: only the digits change.
const NUMERIC = /^[\d\s.,:;/%+×x*\-–—৳$()#'"’★]+$/

// Leading signs (emoji, ✓, ⚠, ▶, ←) and trailing punctuation are kept as they are, so "✓ Saved."
// is found under "Saved" too.
const AFFIX = /^([^A-Za-z0-9]*?)([A-Za-z0-9][\s\S]*?)([\s.,:;!?…→←↗↓↑)'"’]*)$/u

// Curly and straight quotes are the same to the dictionary: the code uses both.
const tidy = (text) => text.replace(/\s+/g, ' ').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').trim()
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function compile(english, bangla) {
  const pieces = english.split(/\{(\d+)\}/)
  const literal = pieces.filter((_, i) => i % 2 === 0).join('')
  // A gap with nothing but punctuation around it would match any text at all, so it is never
  // used. One with a single short word around it ("{0} of {1}") takes only numbers. One with a
  // single plain word ("Share {0}", "for {0}") takes only numbers and words the dictionary
  // knows, so it can't swallow the end of some other sentence.
  const letters = (literal.match(/[A-Za-z]/g) || []).length
  if (letters === 0) return null
  const loose = /^[\sA-Za-z']*$/.test(literal) && literal.trim().split(/\s+/).length === 1
  const order = []
  let source = '^'
  pieces.forEach((piece, i) => {
    if (i % 2 === 0) { source += escape(piece); return }
    order.push(Number(piece))
    // Two gaps side by side ("{2}{3}"): the first takes one word, so it doesn't stop at a letter.
    source += pieces[i + 1] === '' && i + 2 < pieces.length ? '(\\S+)' : '(.+?)'
  })
  const fills = letters < 3 ? 'numbers' : loose ? 'known' : 'any'
  return { pattern: new RegExp(source + '$', 's'), order, bangla, weight: literal.length, fills, dotted: literal.includes('·') }
}

// Swaps the words of a date or time, or returns null when the text holds any other word.
function translateDate(text) {
  const words = text.match(/[A-Za-z]+/g)
  if (!words || !/\d/.test(text)) return null
  if (!words.every((word) => Object.hasOwn(DATE_WORDS, word.toLowerCase()))) return null
  const swapped = text.replace(/[A-Za-z]+/g, (word) => DATE_WORDS[word.toLowerCase()])
  return toBanglaDigits(swapped.replace(/\s{2,}/g, ' ').replace(/\s+,/g, ',').trim())
}

// Builds the translate(text) function for one dictionary of { english: bangla }.
export function createTranslator(dictionary) {
  const exact = new Map()
  const templates = []
  for (const [english, bangla] of Object.entries(dictionary)) {
    const key = tidy(english)
    if (/\{\d+\}/.test(key)) {
      const template = compile(key, bangla)
      if (template) templates.push(template)
    } else {
      exact.set(key, bangla)
    }
  }
  // The template with the most fixed wording wins over a looser one.
  templates.sort((a, b) => b.weight - a.weight)

  // A number or money, an amount such as "12 kg", or words the dictionary has.
  const known = (value) => NUMERIC.test(value) || lookup(value.trim()) != null

  const fill = (value) => {
    if (NUMERIC.test(value)) return toBanglaDigits(value)
    // Only a short value is looked up with templates too; a longer one must be known outright.
    const found = value.trim().split(/\s+/).length <= 5 ? lookup(value) : byWord(tidy(value))
    if (found != null) return found
    return /^\s*\d/.test(value) ? toBanglaDigits(value) : value
  }

  // `dotted`: only templates whose own wording has a "·" in it.
  function byTemplate(text, dotted = false) {
    for (const { pattern, order, bangla, fills, dotted: hasDot } of templates) {
      if (dotted && !hasDot) continue
      const match = pattern.exec(text)
      if (!match) continue
      const captured = match.slice(1)
      // What fills a gap is a name, a number or a few words, never the start of another sentence.
      if (captured.some((value) => /[.!?]\s+\S/.test(value) || value.length > 100)) continue
      if (fills === 'numbers' && !captured.every((value) => NUMERIC.test(value))) continue
      if (fills === 'known' && !captured.every(known)) continue
      const values = []
      order.forEach((slot, i) => { values[slot] = match[i + 1] })
      // The Bangla's own words get Bangla digits; each gap gets its value, translated if known.
      return bangla.split(/\{(\d+)\}/).map((piece, i) => (i % 2 === 0 ? toBanglaDigits(piece) : fill(values[Number(piece)] ?? ''))).join('')
    }
    return null
  }

  // An amount and its unit, such as "5 kg" or "12 pieces", when the unit is in the dictionary.
  function byAmount(text) {
    const amount = /^(\s*[\d৳$][\d\s.,৳$]*?)\s+([A-Za-z][A-Za-z\s-]*)$/.exec(text)
    const unit = amount && byWord(amount[2].trim())
    return unit == null ? null : toBanglaDigits(amount[1]) + ' ' + unit
  }

  function byWord(text) {
    if (exact.has(text)) return exact.get(text)
    // A capital letter at the start differs between a heading and the middle of a sentence.
    const flipped = text[0] === text[0].toUpperCase() ? text[0].toLowerCase() + text.slice(1) : text[0].toUpperCase() + text.slice(1)
    if (exact.has(flipped)) return exact.get(flipped)
    return null
  }

  // Whole matches first ("Share this →" is found under "Share this"), templates after, so a
  // loose template such as "Share {0}" never swallows a sentence the dictionary knows outright.
  function lookup(text) {
    const parts = AFFIX.exec(text)
    const affixed = parts && (parts[1] || parts[3]) ? parts : null
    const wrap = (inner) => {
      const [, before, , after] = affixed
      // An English full stop becomes the Bangla দাঁড়ি, unless the Bangla already ends a sentence.
      const end = /[।?!]$/.test(inner) ? after.replace(/^\./, '') : after.replace(/^\./, '।')
      return before + inner + end
    }
    const word = byWord(text)
    if (word != null) return toBanglaDigits(word)
    const innerWord = affixed && byWord(affixed[2])
    if (innerWord != null) return wrap(toBanglaDigits(innerWord))
    // "Restaurant · Banani, Dhaka · up to 150 guests": each part on its own, names kept, unless
    // a template is written for the whole line with its "·".
    if (/\s·\s/.test(text)) {
      const whole = byTemplate(text, true)
      if (whole != null) return whole
      const parts = text.split(/(\s·\s)/)
      // A part after a "·" may be written in the dictionary with its "· " ("· received {0}").
      const after = (part) => { const found = lookup('· ' + part); return found && found.startsWith('· ') ? found.slice(2) : null }
      const each = parts.map((part, i) => (i % 2 ? part : lookup(part) ?? (i > 0 ? after(part) : null) ?? part))
      return each.some((part, i) => part !== parts[i]) ? each.join('') : null
    }
    const filled = byTemplate(text)
    if (filled != null) return filled
    const innerFilled = affixed && byTemplate(affixed[2])
    if (innerFilled != null) return wrap(innerFilled)
    if (NUMERIC.test(text)) return /\d/.test(text) ? toBanglaDigits(text) : null
    const amount = byAmount(text) ?? translateDate(text)
    if (amount != null) return amount
    // A list such as "Equal splits, Basic contributions": only when every item is known.
    if (/,\s/.test(text)) {
      const parts = text.split(/(,\s+)/)
      const each = parts.map((part, i) => (i % 2 ? part : lookup(part)))
      if (each.every((part) => part != null)) return each.join('')
    }
    return null
  }

  const cache = new Map()
  return function translate(text) {
    if (typeof text !== 'string' || !/[A-Za-z0-9]/.test(text)) return text
    if (cache.has(text)) return cache.get(text)
    const lead = text.match(/^\s*/)[0]
    const trail = text.match(/\s*$/)[0]
    const found = lookup(tidy(text))
    const result = found == null ? text : lead + found + trail
    if (cache.size > 20000) cache.clear()
    cache.set(text, result)
    return result
  }
}
