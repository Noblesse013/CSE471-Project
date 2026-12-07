import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import AuthCard from '../components/AuthCard.jsx'
import FormField from '../components/FormField.jsx'
import { api } from '../lib/api.js'
import { MIN_PASSWORD_LENGTH } from '../lib/roles.js'

// The one-time link a coordinator sends to a collector (#82). The collector chooses a password;
// the backend then starts their session and sends them to the collector dashboard.
export default function CollectorSetupPage() {
  const { token } = useParams()
  const { acceptSession } = useAuth()
  const navigate = useNavigate()
  const [link, setLink] = useState({ status: 'checking', data: null, error: '' })
  const [form, setForm] = useState({ password: '', confirmPassword: '' })
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    api(`/api/collectors/setup/${token}`).then(
      ({ data }) => { if (active) setLink({ status: 'ready', data, error: '' }) },
      (error) => { if (active) setLink({ status: 'invalid', data: null, error: error.message }) },
    )
    return () => { active = false }
  }, [token])

  const update = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }

  async function submit(event) {
    event.preventDefault()
    const found = {}
    if (form.password.length < MIN_PASSWORD_LENGTH) found.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`
    else if (form.password.length > 128) found.password = 'Use at most 128 characters.'
    if (form.confirmPassword !== form.password) found.confirmPassword = 'Passwords do not match.'
    setErrors(found)
    setMessage('')
    if (Object.keys(found).length) return

    setSaving(true)
    try {
      const { data } = await api('/api/collectors/setup', {
        method: 'POST',
        body: { token, password: form.password, confirmPassword: form.confirmPassword },
      })
      acceptSession(data.user)
      navigate(data.redirectTo || '/dashboard/collector', { replace: true })
    } catch (error) {
      setMessage(error.message)
      setSaving(false)
    }
  }

  if (link.status === 'checking') {
    return <AuthCard title="Checking your link" subtitle="This will only take a moment."><p className="text-sm text-gray-600">Loading...</p></AuthCard>
  }

  if (link.status === 'invalid') {
    return (
      <AuthCard
        title="Setup link not valid"
        subtitle="This link has expired or has already been used."
        footer={<>Need a new link? Ask your coordinator. <Link to="/login" className="font-medium text-emerald-700 hover:underline">Log in</Link></>}
      >
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{link.error}</p>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title="Set your password"
      subtitle={`For ${link.data.name} (${link.data.email})`}
      footer={<>Already set your password? <Link to="/login" className="font-medium text-emerald-700 hover:underline">Log in</Link></>}
    >
      <form onSubmit={submit} noValidate>
        <fieldset disabled={saving} className="space-y-4">
          <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            This one-time link works once and expires in 7 days.
          </p>
          {message && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}
          <FormField
            label="New password" name="password" type="password" autoComplete="new-password"
            value={form.password} onChange={update} error={errors.password}
            hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          />
          <FormField
            label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password"
            value={form.confirmPassword} onChange={update} error={errors.confirmPassword}
          />
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-md bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Set password and log in'}
          </button>
        </fieldset>
      </form>
    </AuthCard>
  )
}
