import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/auth-context.js'
import Avatar from '../components/Avatar.jsx'
import { DashboardPage, Notice, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../components/Dashboard.jsx'
import FormField from '../components/FormField.jsx'
import { api } from '../lib/api.js'
import { AVATAR_TYPES, MAX_AVATAR_BYTES, formatPhone, memberSince, normalizeUsername, phoneProblem, usernameProblem } from '../lib/account.js'
import { MIN_PASSWORD_LENGTH, ROLE_LABELS } from '../lib/roles.js'

// /profile: the logged-in person's own account (any role). Their photo, name, @username and phone
// can change; the account ID, email and role can't. Saved changes go back into useAuth(), so the
// navbar shows them at once.
export default function ProfilePage() {
  const { user, acceptSession } = useAuth()
  const [notice, setNotice] = useState(null)
  const say = (message, tone = 'success') => setNotice({ message, tone, at: Date.now() })
  const done = (data, message) => {
    acceptSession(data.user)
    say(message)
  }

  return (
    <DashboardPage eyebrow="Account" title="My profile" subtitle="How you appear on Utshob, and how you log in.">
      <Notice key={notice && notice.at} tone={notice ? notice.tone : 'success'}>{notice && notice.message}</Notice>
      <div className="mt-6 grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="space-y-6">
          <IdentityCard user={user} onSaved={done} onError={(message) => say(message, 'error')} />
          <AccountIdCard user={user} />
        </div>
        <div className="space-y-6">
          <DetailsForm user={user} onSaved={done} />
          <PasswordForm onSaved={done} />
        </div>
      </div>
    </DashboardPage>
  )
}

// The photo, name, @username, role and "member since".
function IdentityCard({ user, onSaved, onError }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)

  async function upload(file) {
    if (!file) return
    if (!AVATAR_TYPES.includes(file.type)) return onError('Choose a JPG, PNG or WebP picture.')
    if (file.size > MAX_AVATAR_BYTES) return onError('Choose a picture smaller than 2 MB.')
    const form = new FormData()
    form.append('photo', file)
    setBusy(true)
    try {
      onSaved(await api('/api/account/photo', { method: 'POST', body: form }).then((r) => r.data), 'Photo updated.')
    } catch (error) {
      onError(error.message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function remove() {
    setBusy(true)
    try {
      onSaved(await api('/api/account/photo', { method: 'DELETE' }).then((r) => r.data), 'Photo removed.')
    } catch (error) {
      onError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="identity-title" className="card p-6 text-center">
      <Avatar user={user} size="lg" className="mx-auto shadow-[4px_4px_0_var(--color-ink)]" />
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <label className={`${SECONDARY_BUTTON} cursor-pointer px-3 py-1.5 text-xs ${busy ? 'pointer-events-none opacity-60' : ''}`}>
          {busy ? 'Saving…' : user.avatarUrl ? 'Change photo' : 'Add a photo'}
          <input ref={input} type="file" accept={AVATAR_TYPES.join(',')} className="sr-only" disabled={busy} onChange={(event) => upload(event.target.files[0])} />
        </label>
        {user.avatarUrl && <button type="button" onClick={remove} disabled={busy} className="link text-xs">Remove photo</button>}
      </div>
      <p className="mt-1 text-xs text-gray-500">JPG, PNG or WebP, up to 2 MB.</p>
      <h2 id="identity-title" className="mt-4 font-display text-2xl text-ink">{user.name}</h2>
      {user.username && <p className="font-semibold text-brand-700">@{user.username}</p>}
      <p className="mt-2 flex flex-wrap items-center justify-center gap-2 text-sm">
        <span className="rounded-full border-2 border-ink bg-butter px-2.5 py-0.5 text-xs font-bold text-ink">{ROLE_LABELS[user.role] || user.role}</span>
        {user.status === 'pending' && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">Pending approval</span>}
      </p>
      {user.createdAt && <p className="mt-3 text-sm text-gray-600">{`Member since ${memberSince(user.createdAt)}`}</p>}
    </section>
  )
}

// The account ID: never changes, for support and look-ups.
function AccountIdCard({ user }) {
  const [copied, setCopied] = useState(false)
  if (!user.accountId) return null
  async function copy() {
    try {
      await navigator.clipboard.writeText(user.accountId)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  return (
    <section aria-labelledby="account-id-title" className="card p-5">
      <h2 id="account-id-title" className="text-sm font-semibold text-gray-900">Account ID</h2>
      <p className="mt-2 flex items-center gap-2">
        <span className="rounded-md border-2 border-ink bg-white px-2.5 py-1 font-mono text-lg font-bold tracking-wider text-ink">{user.accountId}</span>
        <button type="button" onClick={copy} className="link text-sm">{copied ? 'Copied' : 'Copy'}</button>
        <span aria-live="polite" className="sr-only">{copied ? 'Copied' : ''}</span>
      </p>
      <p className="mt-2 text-xs text-gray-600">It never changes. Give it to Utshob support when you need help with your account.</p>
    </section>
  )
}

// The live "is this username free?" check, after a short pause in typing.
function useUsernameCheck(username, current) {
  const [state, setState] = useState({ for: null, available: null, problem: null })
  const clean = normalizeUsername(username)
  const local = clean === current ? null : usernameProblem(clean)
  const needsServer = clean !== current && !local
  useEffect(() => {
    if (!needsServer) return undefined
    let active = true
    const timer = setTimeout(() => {
      api(`/api/account/username?username=${encodeURIComponent(clean)}`).then(
        ({ data }) => active && setState({ for: clean, available: data.available, problem: data.problem }),
        () => active && setState({ for: clean, available: null, problem: null }),
      )
    }, 400)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [clean, needsServer])
  if (clean === current) return { status: 'yours' }
  if (local) return { status: 'bad', problem: local }
  if (state.for !== clean) return { status: 'checking' }
  if (state.available) return { status: 'free' }
  return state.problem ? { status: 'bad', problem: state.problem } : { status: 'unknown' }
}

function DetailsForm({ user, onSaved }) {
  const [values, setValues] = useState({ name: user.name, username: user.username || '', phone: formatPhone(user.phone) })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const check = useUsernameCheck(values.username, user.username)
  const update = (event) => {
    const { name, value } = event.target
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined, form: undefined }))
  }

  const changes = {}
  if (values.name.trim().replace(/\s+/g, ' ') !== user.name) changes.name = values.name
  if (normalizeUsername(values.username) !== (user.username || '')) changes.username = values.username
  if (values.phone.trim() !== formatPhone(user.phone)) changes.phone = values.phone
  const changed = Object.keys(changes).length > 0

  async function submit(event) {
    event.preventDefault()
    const found = {}
    const name = values.name.trim()
    if (name.length < 2 || name.length > 80) found.name = 'Full name must be 2 to 80 characters.'
    if (check.status === 'bad') found.username = check.problem
    const phone = phoneProblem(values.phone)
    if (phone) found.phone = phone
    setErrors(found)
    if (Object.keys(found).length || !changed) return
    setSaving(true)
    try {
      const { data } = await api('/api/account', { method: 'PATCH', body: changes })
      setValues({ name: data.user.name, username: data.user.username || '', phone: formatPhone(data.user.phone) })
      onSaved(data, 'Profile saved.')
    } catch (error) {
      setErrors(error.code === 'USERNAME_TAKEN' ? { username: error.message } : { form: error.message })
    } finally {
      setSaving(false)
    }
  }

  const usernameHint = {
    yours: 'Your username. Letters, numbers, dots and underscores.',
    checking: 'Checking…',
    free: '✓ This username is free.',
    unknown: 'Letters, numbers, dots and underscores.',
  }[check.status]

  return (
    <section aria-labelledby="details-title" className="card p-6">
      <h2 id="details-title" className="section-title">Your details</h2>
      <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
        <FormField label="Full name" name="name" value={values.name} onChange={update} error={errors.name} autoComplete="name" maxLength={80} />
        <FormField
          label="Username"
          name="username"
          value={values.username}
          onChange={update}
          error={errors.username || (check.status === 'bad' ? check.problem : undefined)}
          hint={usernameHint}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={31}
        />
        <FormField label="Phone" name="phone" type="tel" value={values.phone} onChange={update} error={errors.phone} hint="Optional. Like 01712-345678." autoComplete="tel" />
        <FormField label="Email" name="email" type="email" value={user.email} readOnly disabled hint="You log in with it, so it can't be changed here." />
        {errors.form && <p role="alert" className="field-error sm:col-span-2">{errors.form}</p>}
        <div className="sm:col-span-2 flex justify-end">
          <button type="submit" disabled={saving || !changed} className={PRIMARY_BUTTON}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </section>
  )
}

function PasswordForm({ onSaved }) {
  const empty = { currentPassword: '', newPassword: '', confirmPassword: '' }
  const [values, setValues] = useState(empty)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const update = (event) => {
    const { name, value } = event.target
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined, form: undefined }))
  }

  async function submit(event) {
    event.preventDefault()
    const found = {}
    if (!values.currentPassword) found.currentPassword = 'Enter your current password.'
    if (values.newPassword.length < MIN_PASSWORD_LENGTH) found.newPassword = `At least ${MIN_PASSWORD_LENGTH} characters.`
    else if (values.newPassword === values.currentPassword) found.newPassword = 'Choose a password different from your current one.'
    if (values.confirmPassword !== values.newPassword) found.confirmPassword = 'The new passwords do not match.'
    setErrors(found)
    if (Object.keys(found).length) return
    setSaving(true)
    try {
      const { data } = await api('/api/account/password', { method: 'POST', body: values })
      setValues(empty)
      onSaved(data, 'Password changed. Other devices have been logged out.')
    } catch (error) {
      setErrors(error.code === 'WRONG_PASSWORD' ? { currentPassword: error.message } : { form: error.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby="password-title" className="card p-6">
      <h2 id="password-title" className="section-title">Password</h2>
      <p className="mt-2 text-sm text-gray-600">Changing it logs you out on every other phone and computer. You stay logged in here.</p>
      <form onSubmit={submit} noValidate className="mt-4 grid gap-4 sm:grid-cols-3">
        <FormField label="Current password" name="currentPassword" type="password" value={values.currentPassword} onChange={update} error={errors.currentPassword} autoComplete="current-password" />
        <FormField label="New password" name="newPassword" type="password" value={values.newPassword} onChange={update} error={errors.newPassword} hint={`At least ${MIN_PASSWORD_LENGTH} characters.`} autoComplete="new-password" />
        <FormField label="Repeat new password" name="confirmPassword" type="password" value={values.confirmPassword} onChange={update} error={errors.confirmPassword} autoComplete="new-password" />
        {errors.form && <p role="alert" className="field-error sm:col-span-3">{errors.form}</p>}
        <div className="sm:col-span-3 flex justify-end">
          <button type="submit" disabled={saving} className={SECONDARY_BUTTON}>{saving ? 'Changing…' : 'Change password'}</button>
        </div>
      </form>
    </section>
  )
}
