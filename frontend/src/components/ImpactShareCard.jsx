import { useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context.js'
import { shareCardFileName } from '../lib/shareCard.js'
import { tr, useLanguage } from '../i18n/language.js'

// "Share my impact" on the donor's impact page: draws a festive 1080×1350 picture of what their
// food has done (good for a post or a story), to download or share from the phone's share menu.
// Drawn in the browser on a canvas; nothing is uploaded. `lines` is from lib/shareCard.js
// shareCardLines; keep it memoised, since a new one redraws the picture.
export default function ImpactShareCard({ lines }) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [picture, setPicture] = useState(null) // { url, blob }
  const [error, setError] = useState('')
  // The picture is drawn, not part of the page, so its words are put in the chosen language here.
  const language = useLanguage() // a change of language draws the picture again
  const text = lines ? `${tr(lines.big)} ${tr(lines.under)}` : ''

  useEffect(() => {
    if (!open || !lines) return undefined
    let active = true
    let url = null
    drawCard(lines, user.name).then(
      (blob) => {
        if (!active) return
        url = URL.createObjectURL(blob)
        setPicture({ url, blob })
      },
      () => active && setError('Couldn’t draw the picture in this browser.'),
    )
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [open, lines, user.name, language])

  if (!lines) return null
  const file = picture ? new File([picture.blob], shareCardFileName(), { type: 'image/png' }) : null
  const canShare = Boolean(file && navigator.canShare && navigator.canShare({ files: [file] }))

  async function share() {
    try {
      await navigator.share({ files: [file], title: tr('My Utshob impact'), text: `${text}. ${tr('Share your leftovers too, with Utshob.')}` })
    } catch {
      // Closing the share menu is not an error.
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn btn-primary mt-6">
        ✨ Share my impact
      </button>
    )
  }

  return (
    <section aria-labelledby="share-card-heading" className="card mt-6 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink bg-blush px-5 py-4 sm:px-6">
        <h2 id="share-card-heading" className="section-title">Your impact picture</h2>
        <button type="button" onClick={() => setOpen(false)} className="btn btn-secondary btn-sm">Close</button>
      </div>
      <div className="grid items-center gap-6 p-5 sm:p-6 md:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-[18rem]">
          {picture
            ? <img src={picture.url} alt={`${text}. ${lines.facts.map((f) => `${tr(String(f.value))} ${tr(f.label)}`).join(', ')}.`} className="w-full rounded-[10px] border-2 border-ink shadow-[4px_4px_0_var(--color-ink)]" />
            : <div className="grid aspect-[4/5] place-items-center rounded-[10px] border-2 border-dashed border-ink/30 text-sm text-gray-600">{error || 'Drawing…'}</div>}
        </div>
        <div>
          <p className="text-sm text-gray-800">
            Post it on Facebook or Instagram, or send it in WhatsApp, so more people share their leftovers
            instead of throwing them away. The picture is made here in your browser; nothing is uploaded.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {picture && <a href={picture.url} download={shareCardFileName()} className="btn btn-primary">Download picture</a>}
            {canShare && <button type="button" onClick={share} className="btn btn-secondary">Share…</button>}
          </div>
        </div>
      </div>
    </section>
  )
}

// ---------- Drawing ----------

const W = 1080
const H = 1350
const INK = '#3a144e'
const PAPER = '#fffdf7'
const BRAND = '#c0105e'
const FLAGS = ['#ffa812', '#00a9a6', '#ffe390', '#2f9a45', '#ffc6dd']
const PILLS = ['#00a9a6', '#ffa812', '#c4e8ab', '#ffc6dd']
const DISPLAY = 'Bungee, "Baloo Da 2", sans-serif'
const SANS = '"Baloo Da 2", "Segoe UI", sans-serif'

async function drawCard(lines, name) {
  if (document.fonts) {
    await Promise.all([document.fonts.load('80px Bungee'), document.fonts.load('700 40px "Baloo Da 2"'), document.fonts.load('600 34px "Baloo Da 2"', 'উৎসব')])
  }
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d')

  // Pink background with sun rays from the top.
  c.fillStyle = BRAND
  c.fillRect(0, 0, W, H)
  c.save()
  c.translate(W / 2, 260)
  c.fillStyle = 'rgba(255,255,255,0.08)'
  for (let i = 0; i < 24; i += 2) {
    c.beginPath()
    c.moveTo(0, 0)
    c.arc(0, 0, 1800, (i * Math.PI) / 12, ((i + 1) * Math.PI) / 12)
    c.closePath()
    c.fill()
  }
  c.restore()

  // Bunting along the top.
  const flag = W / 18
  for (let i = 0; i < 18; i += 1) {
    c.beginPath()
    c.moveTo(i * flag + 4, 0)
    c.lineTo((i + 1) * flag - 4, 0)
    c.lineTo((i + 0.5) * flag, 78)
    c.closePath()
    c.fillStyle = FLAGS[i % FLAGS.length]
    c.fill()
  }

  marigold(c, 10, H - 20, 150)
  marigold(c, W - 40, 330, 110)
  sparkle(c, W - 170, H - 210, 26)
  sparkle(c, 150, 260, 18)

  // The title in white.
  c.textAlign = 'center'
  c.fillStyle = INK
  c.font = `64px ${DISPLAY}`
  const title = tr('MY UTSHOB IMPACT')
  c.fillText(title, W / 2 + 5, 195)
  c.fillStyle = PAPER
  c.fillText(title, W / 2, 190)

  // The paper card, a little crooked, with an ink shadow.
  const card = { x: 100, y: 260, w: W - 200, h: 820 }
  c.save()
  c.translate(W / 2, card.y + card.h / 2)
  c.rotate((-1.6 * Math.PI) / 180)
  c.translate(-W / 2, -(card.y + card.h / 2))
  roundRect(c, card.x + 14, card.y + 14, card.w, card.h, 34)
  c.fillStyle = INK
  c.fill()
  roundRect(c, card.x, card.y, card.w, card.h, 34)
  c.fillStyle = PAPER
  c.fill()
  c.lineWidth = 6
  c.strokeStyle = INK
  c.stroke()

  // Tape.
  c.save()
  c.translate(W / 2, card.y)
  c.rotate((-4 * Math.PI) / 180)
  c.fillStyle = 'rgba(155,230,224,0.85)'
  c.fillRect(-90, -24, 180, 48)
  c.restore()

  // The big amount, as large as fits.
  const big = tr(lines.big)
  let size = 170
  c.font = `${size}px ${DISPLAY}`
  while (c.measureText(big).width > card.w - 100 && size > 60) {
    size -= 6
    c.font = `${size}px ${DISPLAY}`
  }
  c.fillStyle = '#ffa812'
  c.fillText(big, W / 2 + 7, card.y + 250 + 7)
  c.fillStyle = INK
  c.fillText(big, W / 2, card.y + 250)

  c.font = `700 46px ${SANS}`
  c.fillText(fit(c, tr(lines.under), card.w - 80), W / 2, card.y + 330)
  if (lines.more) {
    c.font = `500 34px ${SANS}`
    c.fillStyle = '#5b3a6b'
    c.fillText(fit(c, tr(lines.more), card.w - 120), W / 2, card.y + 385)
  }

  // The facts as coloured pills.
  let y = card.y + 450
  lines.facts.slice(0, 3).forEach((fact, i) => {
    const pill = { x: card.x + 70, w: card.w - 140, h: 92 }
    roundRect(c, pill.x + 6, y + 6, pill.w, pill.h, 20)
    c.fillStyle = INK
    c.fill()
    roundRect(c, pill.x, y, pill.w, pill.h, 20)
    c.fillStyle = PILLS[i % PILLS.length]
    c.fill()
    c.lineWidth = 4
    c.strokeStyle = INK
    c.stroke()
    c.textAlign = 'left'
    c.fillStyle = INK
    c.font = `52px ${DISPLAY}`
    const number = tr(String(fact.value))
    c.fillText(number, pill.x + 30, y + 66)
    const numberWidth = c.measureText(number).width
    c.font = `700 36px ${SANS}`
    c.fillText(fit(c, tr(fact.label), pill.w - numberWidth - 80), pill.x + 30 + numberWidth + 22, y + 60)
    c.textAlign = 'center'
    y += 118
  })
  c.restore()

  // Who, and the call to share.
  c.fillStyle = PAPER
  c.font = `700 40px ${SANS}`
  c.fillText(fit(c, `— ${name}`, W - 200), W / 2, 1175)
  c.font = `600 34px ${SANS}`
  c.fillText(tr('Have leftovers? Share them with Utshob · উৎসব'), W / 2, 1245)

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), 'image/png'))
}

// Text cut short with … so it fits `width`.
function fit(c, text, width) {
  if (c.measureText(text).width <= width) return text
  let cut = text
  while (cut.length > 1 && c.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath()
  c.moveTo(x + r, y)
  c.arcTo(x + w, y, x + w, y + h, r)
  c.arcTo(x + w, y + h, x, y + h, r)
  c.arcTo(x, y + h, x, y, r)
  c.arcTo(x, y, x + w, y, r)
  c.closePath()
}

// A marigold: two rings of orange petals around a pink centre, outlined in ink.
function marigold(c, x, y, r) {
  c.save()
  c.translate(x, y)
  c.lineWidth = 5
  c.strokeStyle = INK
  for (const [ring, colour, count] of [[1, '#f08a00', 14], [0.68, '#ffa812', 11]]) {
    for (let i = 0; i < count; i += 1) {
      c.save()
      c.rotate((i / count) * Math.PI * 2)
      c.beginPath()
      c.ellipse(0, -r * ring * 0.58, r * ring * 0.26, r * ring * 0.44, 0, 0, Math.PI * 2)
      c.fillStyle = colour
      c.fill()
      c.stroke()
      c.restore()
    }
  }
  c.beginPath()
  c.arc(0, 0, r * 0.2, 0, Math.PI * 2)
  c.fillStyle = '#ec207a'
  c.fill()
  c.stroke()
  c.restore()
}

function sparkle(c, x, y, r) {
  c.save()
  c.translate(x, y)
  c.beginPath()
  for (let i = 0; i < 8; i += 1) {
    const d = i % 2 === 0 ? r : r * 0.28
    const a = (i / 8) * Math.PI * 2
    c.lineTo(Math.sin(a) * d, -Math.cos(a) * d)
  }
  c.closePath()
  c.fillStyle = '#ffe390'
  c.fill()
  c.restore()
}
