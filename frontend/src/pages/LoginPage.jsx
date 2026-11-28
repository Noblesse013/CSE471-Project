import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import AuthCard from '../components/AuthCard.jsx'
import FormField from '../components/FormField.jsx'

export default function LoginPage() {
  const { user, loading, login } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  if (loading) return null
  if (user) return <Navigate to={`/dashboard/${user.role}`} replace />

  const update = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }

  async function submit(event) {
    event.preventDefault()
    const found = {}
    if (!form.email.trim()) found.email = 'Enter your email.'
    if (!form.password) found.password = 'Enter your password.'
    setErrors(found)
    setMessage('')
    if (Object.keys(found).length) return

    setSaving(true)
    try {
      navigate(await login(form.email.trim(), form.password), { replace: true })
    } catch (error) {
      // Wrong email or password, too many attempts, or the server is down: the backend's message says which.
      setMessage(error.message)
      setSaving(false)
    }
  }

  return (
    <AuthCard
      title="Log in"
      subtitle="Welcome back to UTSHOB."
      footer={<>New here? <Link to="/register" className="font-medium text-emerald-700 hover:underline">Create an account</Link></>}
    >
      <form onSubmit={submit} noValidate>
        <fieldset disabled={saving} className="space-y-4">
        {message && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}
        <FormField label="Email" name="email" type="email" autoComplete="email" value={form.email} onChange={update} error={errors.email} />
        <FormField
          label="Password" name="password" type="password" autoComplete="current-password"
          value={form.password} onChange={update} error={errors.password}
        />
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-md bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? 'Logging in…' : 'Log in'}
        </button>
        </fieldset>
      </form>
    </AuthCard>
  )
}
