import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { NoteBox } from '../components/ContextCard.jsx'
import { DashboardPage, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../components/Dashboard.jsx'
import LoadError from '../components/LoadError.jsx'
import { formatDhaka } from '../lib/events.js'
import {
  createLinkCode, messageTypesFor, getTelegramStatus, setTelegramReminders, timeLeft, unlinkTelegram,
} from '../lib/telegram.js'
import { telegramLinks } from '../lib/telegramLinks.js'
import { useNow } from '../lib/useNow.js'

// /settings/telegram (#86): link a Telegram chat with a one-time code, turn reminders on or off,
// and unlink. Laid out like the "Telegram Notification Settings" mockup (Figma): connection and
// reminders on the left, the messages they will get on the right.

const CARD = 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm'
const DANGER_BUTTON = 'rounded-md bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-60'
const POLL_MS = 4000

export default function TelegramSettingsPage() {
  const { user } = useAuth()
  const [status, setStatus] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [linkCode, setLinkCode] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  const now = useNow(1000)

  // Every setState here runs after the request answers, never synchronously in the effect.
  const load = useCallback(() => getTelegramStatus().then(
    (data) => {
      setStatus(data)
      setLoadError(null)
    },
    (err) => setLoadError(err),
  ), [])

  useEffect(() => { load() }, [load])

  const codeLeft = linkCode ? timeLeft(linkCode.expiresAt, now) : null

  // While a code is showing, check every few seconds whether they pressed Start in Telegram.
  useEffect(() => {
    if (!linkCode || !codeLeft || status?.linked) return
    const timer = setInterval(async () => {
      try {
        const fresh = await getTelegramStatus()
        setStatus(fresh)
        if (fresh.linked) {
          setLinkCode(null)
          setNotice('Telegram is linked.')
        }
      } catch {
        // A missed check is fine; the next one (or "Check again") tries again.
      }
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [linkCode, codeLeft, status?.linked])

  async function run(action, label, work) {
    setBusy(action)
    setError('')
    setNotice('')
    try {
      await work()
      if (label) setNotice(label)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const getCode = () => run('code', '', async () => setLinkCode(await createLinkCode()))

  const checkAgain = () => run('check', '', async () => {
    const fresh = await getTelegramStatus()
    setStatus(fresh)
    if (fresh.linked) {
      setLinkCode(null)
      setNotice('Telegram is linked.')
    } else {
      setError('Not linked yet. Open the link in Telegram and press Start, then check again.')
    }
  })

  const toggleReminders = (enabled) => run('reminders', '', async () => {
    const data = await setTelegramReminders(enabled)
    setStatus((current) => ({ ...current, reminders: data.reminders }))
    setNotice(data.reminders ? 'Telegram reminders are on.' : 'Telegram reminders are off.')
  })

  const unlink = async () => {
    await run('unlink', 'Telegram unlinked. You will get no more Telegram messages.', async () => {
      await unlinkTelegram()
      setStatus((current) => ({ ...current, linked: false, reminders: false, linkedAt: null }))
    })
    setConfirmUnlink(false)
  }

  return (
    <DashboardPage
      eyebrow="Settings"
      title="Telegram notifications"
      subtitle="Get Utshob reminders and updates in Telegram: assignments, pickup times, delays and cancellations."
    >
      <Notice>{notice}</Notice>
      {error && <p role="alert" className="mt-6 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {loadError && <div className="mt-8"><LoadError error={loadError} onRetry={load} what="your Telegram settings" /></div>}
      {!status && !loadError && <p className="mt-8 text-sm text-gray-500">Loading…</p>}

      {status && (
        <div className="mt-8 grid items-start gap-6 lg:grid-cols-5">
          <div className="space-y-6 lg:col-span-2">
            <ConnectionCard
              status={status}
              linkCode={linkCode}
              codeLeft={codeLeft}
              busy={busy}
              onGetCode={getCode}
              onCheckAgain={checkAgain}
              onUnlink={() => setConfirmUnlink(true)}
            />
            <RemindersCard status={status} busy={busy} onToggle={toggleReminders} />
          </div>
          <MessagesCard role={user.role} />
        </div>
      )}

      <ConfirmDialog
        open={confirmUnlink}
        title="Unlink Telegram?"
        confirmLabel="Unlink"
        danger
        busy={busy === 'unlink'}
        onConfirm={unlink}
        onCancel={() => setConfirmUnlink(false)}
      >
        <p>Reminders turn off and Utshob forgets this Telegram chat. You can link it again any time.</p>
      </ConfirmDialog>
    </DashboardPage>
  )
}

function StatusPill({ linked }) {
  return linked
    ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800"><Dot />Connected</span>
    : <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700"><Dot />Not linked</span>
}

function Dot() {
  return <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
}

function PlaneIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className="h-7 w-7 shrink-0 text-emerald-700">
      <path d="M22 2 11 13" />
      <path d="M22 2 15 22l-4-9-9-4 20-7Z" />
    </svg>
  )
}

// "Open Telegram" opens the t.me page in a new tab: it works in every browser and on phones opens
// the app straight away. Some desktop browsers ignore a direct tg:// link, so that is only the
// small extra link below, for people with the Telegram app on this computer.
function AppLink({ href }) {
  return (
    <p className="text-xs text-gray-500">
      Have the Telegram app on this computer? <a href={href} className="font-medium text-emerald-700 underline">Open it in the app</a>.
    </p>
  )
}

function ConnectionCard({ status, linkCode, codeLeft, busy, onGetCode, onCheckAgain, onUnlink }) {
  const setUp = Boolean(status.botUsername)
  const chat = telegramLinks(status.botUsername)
  const start = linkCode ? telegramLinks(linkCode.botUsername, linkCode.code) : null
  return (
    <section className={CARD}>
      <h2 className="text-lg font-semibold text-gray-900">Telegram connection</h2>
      <div className="mt-4 flex items-start gap-3">
        <PlaneIcon />
        <div>
          <p className="text-sm font-semibold text-gray-900">{status.botUsername ? `@${status.botUsername}` : 'Utshob bot'}</p>
          <div className="mt-1"><StatusPill linked={status.linked} /></div>
        </div>
      </div>

      {status.linked ? (
        <>
          <p className="mt-4 text-sm text-gray-600">
            Your Telegram chat is linked{status.linkedAt && <> since {formatDhaka(status.linkedAt, { dateStyle: 'medium', timeStyle: 'short' })}</>}.
            Send <code className="rounded bg-gray-100 px-1">/stop</code> to the bot to pause reminders.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {chat && <a href={chat.web} target="_blank" rel="noreferrer" className={PRIMARY_BUTTON}>Open Telegram</a>}
            <button type="button" onClick={onUnlink} disabled={Boolean(busy)} className={DANGER_BUTTON}>
              Unlink Telegram
            </button>
          </div>
          {chat && <div className="mt-3"><AppLink href={chat.app} /></div>}
        </>
      ) : !setUp ? (
        <div className="mt-4">
          <NoteBox tone="amber" title="Telegram isn't set up yet">
            The site's Telegram bot hasn't been configured. Please try again later.
          </NoteBox>
        </div>
      ) : linkCode && codeLeft ? (
        <div className="mt-4 space-y-3">
          <NoteBox title="Open Telegram and press Start">
            The link works once and expires in {codeLeft}. This page updates by itself when you're linked.
          </NoteBox>
          <div className="flex flex-wrap gap-3">
            <a href={linkCode.startUrl} target="_blank" rel="noreferrer" className={PRIMARY_BUTTON}>Open Telegram</a>
            <button type="button" onClick={onCheckAgain} disabled={Boolean(busy)} className={SECONDARY_BUTTON}>
              {busy === 'check' ? 'Checking…' : 'Check again'}
            </button>
          </div>
          {start && <AppLink href={start.app} />}
          <p className="text-xs text-gray-500">
            On another device? Send <code className="rounded bg-gray-100 px-1">/start {linkCode.code}</code> to @{linkCode.botUsername}.
          </p>
        </div>
      ) : (
        <>
          <p className="mt-4 text-sm text-gray-600">
            No Telegram account is linked. Get a one-time link, open it in Telegram and press Start.
          </p>
          {linkCode && <p className="mt-2 text-sm text-amber-800">That link expired. Get a new one.</p>}
          <button type="button" onClick={onGetCode} disabled={Boolean(busy)} className={`mt-4 ${PRIMARY_BUTTON} disabled:opacity-60`}>
            {busy === 'code' ? 'Getting a link…' : 'Link Telegram'}
          </button>
        </>
      )}
    </section>
  )
}

function RemindersCard({ status, busy, onToggle }) {
  const disabled = !status.linked || !status.canUseReminders || Boolean(busy)
  return (
    <section className={CARD}>
      <h2 className="text-lg font-semibold text-gray-900">Reminders</h2>
      <p className="mt-1 text-sm text-gray-600">Choose whether Utshob sends you Telegram messages.</p>
      <label className={`mt-4 flex items-start gap-3 ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}>
        <input
          type="checkbox"
          checked={status.reminders}
          disabled={disabled}
          onChange={(event) => onToggle(event.target.checked)}
          className="mt-0.5 h-5 w-5 accent-emerald-700"
        />
        <span>
          <span className="block text-sm font-semibold text-gray-900">Pickup reminders and updates</span>
          <span className="block text-xs text-gray-500">Reminders before the pickup window, plus assignments, delays and cancellations.</span>
        </span>
      </label>
      {!status.canUseReminders && (
        <div className="mt-4">
          <NoteBox tone="amber" title="Not in your plan">
            Telegram reminders come with a paid plan for hosts. Coordinators, collectors and donors get them free.
          </NoteBox>
        </div>
      )}
      {status.canUseReminders && !status.linked && (
        <p className="mt-4 text-xs text-gray-500">Link Telegram first to turn reminders on.</p>
      )}
    </section>
  )
}

function MessagesCard({ role }) {
  return (
    <section className={`${CARD} lg:col-span-3`}>
      <h2 className="text-lg font-semibold text-gray-900">What you&apos;ll get in Telegram</h2>
      <p className="mt-1 text-sm text-gray-600">Once Telegram is linked and reminders are on, Utshob messages you about:</p>
      <ul className="mt-4 space-y-3">
        {messageTypesFor(role).map((message) => (
          <li key={message.title} className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
            <p className="text-sm font-semibold text-emerald-700">{message.title}</p>
            <p className="mt-1 text-sm text-gray-800">{message.text}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
