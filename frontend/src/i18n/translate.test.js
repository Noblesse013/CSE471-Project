import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTranslator, toBanglaDigits } from './translate.js'
import bangla from './bn/index.js'

const translate = createTranslator({
  'Save': 'সংরক্ষণ করুন',
  'Saved': 'সংরক্ষিত হয়েছে',
  'Wedding': 'বিয়ে',
  'Published': 'প্রকাশিত',
  '{0} guests are coming': '{0} জন অতিথি আসছেন',
  'Status: {0}': 'অবস্থা: {0}',
  '{0} of {1} done': '{1}টির মধ্যে {0}টি শেষ',
  'Delete "{0}"?': '"{0}" মুছবেন?',
  '{0}': 'never used',
  '{0} of {1}': '{1}-এর মধ্যে {0}',
  'Share {0}': '{0} শেয়ার করুন',
  '{0} left': '{0} বাকি',
  'Hello, {0}': 'স্বাগতম, {0}',
  '{0} active {1}{2}': '{0}টি সক্রিয় {1}{2}',
  'event': 'অনুষ্ঠান',
  'kg': 'কেজি',
  'on your {0} plan': 'আপনার {0} প্ল্যানে',
})

test('a one-word template only takes numbers and known words, so it never eats a sentence', () => {
  assert.equal(translate('Share Wedding'), 'বিয়ে শেয়ার করুন')
  assert.equal(translate('3 kg left'), '৩ কেজি বাকি')
  // A number followed by words the dictionary doesn't know is not an amount.
  assert.equal(translate('148 headcount left'), '148 headcount left')
  assert.equal(translate('Share it with an orphanage nearby.'), 'Share it with an orphanage nearby.')
  assert.equal(translate('Hello, Demo Event Host'), 'স্বাগতম, Demo Event Host')
})

test('a gap never takes the start of another sentence', () => {
  assert.equal(translate('Share Wedding. Then more text here.'), 'Share Wedding. Then more text here.')
})

test('two gaps side by side split at a word, not a letter', () => {
  assert.equal(translate('2 active event on your Starter plan'), '২টি সক্রিয় অনুষ্ঠান আপনার Starter প্ল্যানে')
})

test('a known word or sentence comes out in Bangla', () => {
  assert.equal(translate('Save'), 'সংরক্ষণ করুন')
  assert.equal(translate('  Save  '), '  সংরক্ষণ করুন  ')
  assert.equal(translate('save'), 'সংরক্ষণ করুন')
})

test('signs before and punctuation after are kept, and a full stop becomes a দাঁড়ি', () => {
  assert.equal(translate('✓ Saved.'), '✓ সংরক্ষিত হয়েছে।')
  assert.equal(translate('Save →'), 'সংরক্ষণ করুন →')
})

test('a template puts the filled-in parts where the Bangla wants them, with Bangla digits', () => {
  assert.equal(translate('12 guests are coming'), '১২ জন অতিথি আসছেন')
  assert.equal(translate('3 of 10 done'), '১০টির মধ্যে ৩টি শেষ')
})

test('a filled-in part is translated when the dictionary knows it, and kept when it does not', () => {
  assert.equal(translate('Status: Published'), 'অবস্থা: প্রকাশিত')
  assert.equal(translate('Delete "Rahim\'s Mezban"?'), '"Rahim\'s Mezban" মুছবেন?')
})

test('a template that is only a gap is never used, so unknown text stays English', () => {
  assert.equal(translate('Rahim & Nadia'), 'Rahim & Nadia')
  assert.equal(translate('3 of 7'), '৭-এর মধ্যে ৩')
  assert.equal(translate('Bank of Asia'), 'Bank of Asia')
  assert.equal(translate('Biryani for 200'), 'Biryani for 200')
})

test('numbers, money and dates get Bangla digits and month names', () => {
  assert.equal(translate('৳12,500'), '৳১২,৫০০')
  assert.equal(translate('42'), '৪২')
  assert.equal(translate('Sat, 14 Mar 2026, 7:30 pm'), 'শনি, ১৪ মার্চ ২০২৬, ৭:৩০ অপরাহ্ণ')
  assert.equal(translate('14 March 2026'), '১৪ মার্চ ২০২৬')
  assert.equal(toBanglaDigits('2026-01-09'), '২০২৬-০১-০৯')
})

test('text with no letters or digits is returned untouched', () => {
  assert.equal(translate('🎉'), '🎉')
  assert.equal(translate(''), '')
})

// Bangla may leave a gap out (an English plural "s" has nothing to fill in Bangla), but it can
// never use a gap the English doesn't have.
test('every Bangla entry is Bangla and uses only the gaps its English has', () => {
  for (const [english, value] of Object.entries(bangla)) {
    assert.equal(typeof value, 'string', english)
    assert.ok(value.trim(), `"${english}" has no Bangla`)
    assert.match(value, /[\u0980-\u09FF]/, `"${english}" has no Bangla letters`)
    const gaps = new Set(english.match(/\{\d+\}/g) || [])
    for (const gap of value.match(/\{\d+\}/g) || []) assert.ok(gaps.has(gap), `"${english}": its Bangla uses ${gap}`)
  }
})
