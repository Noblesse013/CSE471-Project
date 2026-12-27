import { useSyncExternalStore } from 'react'
import { startDomTranslator } from './dom.js'
import { createTranslator } from './translate.js'

// The site's language: English or Bangla, chosen with the switch in the navbar and kept in this
// browser. A link can choose it too: ?lang=bn (or ?lang=en), handy for sending guests a Bangla
// invitation. The Bangla wording is downloaded only when someone picks Bangla.

const KEY = 'utshob.language'
export const LANGUAGES = ['en', 'bn']

let current = 'en'
let translateToBangla = null
let stop = null
let loading = null
const listeners = new Set()
const nativeConfirm = typeof window !== 'undefined' ? window.confirm.bind(window) : null
const nativeAlert = typeof window !== 'undefined' ? window.alert.bind(window) : null

function chosenLanguage() {
  try {
    const asked = new URLSearchParams(window.location.search).get('lang')
    if (LANGUAGES.includes(asked)) {
      localStorage.setItem(KEY, asked)
      return asked
    }
    return localStorage.getItem(KEY) === 'bn' ? 'bn' : 'en'
  } catch {
    return 'en'
  }
}

function loadBangla() {
  loading ??= import('./bn/index.js').then((module) => {
    translateToBangla = createTranslator(module.default)
  })
  return loading
}

// Words the code shows outside the page (a confirm box, a picture drawn on a canvas, a share
// message) go through tr() so they follow the language too.
export const tr = (text) => (current === 'bn' && translateToBangla ? translateToBangla(text) : text)

function apply(language) {
  current = language
  document.documentElement.lang = language
  if (language === 'bn' && !stop) {
    stop = startDomTranslator(translateToBangla)
    window.confirm = (message) => nativeConfirm(translateToBangla(String(message)))
    window.alert = (message) => nativeAlert(translateToBangla(String(message)))
  } else if (language === 'en' && stop) {
    stop()
    stop = null
    window.confirm = nativeConfirm
    window.alert = nativeAlert
  }
  listeners.forEach((listener) => listener())
}

export async function setLanguage(language) {
  if (!LANGUAGES.includes(language) || language === current) return
  try { localStorage.setItem(KEY, language) } catch { /* private mode: it lasts for this visit */ }
  if (language === 'bn') await loadBangla()
  apply(language)
}

// Called once in main.jsx, before React draws the first page. A visitor who chose Bangla sees
// the page only once the Bangla is in, never a flash of English first.
export function installLanguage() {
  if (chosenLanguage() !== 'bn') return
  const root = document.documentElement
  root.dataset.languageLoading = ''
  loadBangla()
    .then(() => apply('bn'))
    .catch(() => { /* offline or the file failed: stay in English */ })
    .finally(() => { delete root.dataset.languageLoading })
}

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useLanguage = () => useSyncExternalStore(subscribe, () => current, () => 'en')
