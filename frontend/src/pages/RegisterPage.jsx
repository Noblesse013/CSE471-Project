import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import AuthCard from '../components/AuthCard.jsx'
import FormField from '../components/FormField.jsx'
import { COORDINATOR_TYPES, MIN_PASSWORD_LENGTH, NEEDS_VERIFICATION, SIGNUP_ROLES } from '../lib/roles.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMPTY = { name: '', email: '', password: '', confirmPassword: '', role: '', coordinatorType: '' }

// The same rules the backend checks, so most mistakes show up before the form is sent.
function validate(form) {
  const errors = {}
  const name = form.name.trim()
  if (name.length < 2 || name.length > 80) errors.name = 'Full name must be 2 to 80 characters.'
  if (!EMAIL.test(form.email.trim())) errors.email = 'Enter a valid email address.'
  if (form.password.length < MIN_PASSWORD_LENGTH) errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  else if (form.password.length > 128) errors.password = 'Use at most 128 characters.'
  if (form.confirmPassword !== form.password) errors.confirmPassword = 'Passwords do not match.'
  if (!form.role) errors.role = 'Choose what you will use UTSHOB for.'
  if (form.role === 'coordinator' && !form.coordinatorType) errors.coordinatorType = 'Choose orphanage or street outreach.'
  return errors
}

export default function RegisterPage() {
  const { user, loading, register } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY)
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
    const found = validate(form)
    setErrors(found)
    setMessage('')
    if (Object.keys(found).length) return

    setSaving(true)
    try {
      const body = {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        confirmPassword: form.confirmPassword,
        role: form.role,
        ...(form.role === 'coordinator' ? { coordinatorType: form.coordinatorType } : {}),
      }
      navigate(await register(body), { replace: true })
    } catch (error) {
      if (error.code === 'EMAIL_TAKEN') setErrors({ email: error.message })
      else setMessage(error.message)
      setSaving(false)
    }
  }

  const verificationNote = {
    vendor: 'Vendor accounts start as pending.',
    coordinator: 'Coordinator accounts start as pending.',
  }

  return (
    <AuthCard
      title="Create your account"
      subtitle="One account for events, vendors and food sharing."
      footer={<>Already have an account? <Link to="/login" className="font-medium text-emerald-700 hover:underline">Log in</Link></>}
    >
      <form onSubmit={submit} noValidate>
        {/* Locked while saving, so the answer (e.g. "email taken") always matches what is on screen. */}
        <fieldset disabled={saving} className="space-y-4">
        {message && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}
        <FormField label="Full name" name="name" autoComplete="name" value={form.name} onChange={update} error={errors.name} />
        <FormField label="Email" name="email" type="email" autoComplete="email" value={form.email} onChange={update} error={errors.email} />
        <FormField
          label="Password" name="password" type="password" autoComplete="new-password"
          value={form.password} onChange={update} error={errors.password} hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        />
        <FormField
          label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password"
          value={form.confirmPassword} onChange={update} error={errors.confirmPassword}
        />

        <fieldset
          role="radiogroup"
          aria-invalid={errors.role ? 'true' : undefined}
          aria-describedby={errors.role ? 'role-error' : undefined}
        >
          <legend className="text-sm font-medium text-gray-800">I am a…</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {SIGNUP_ROLES.map((role) => (
              <label
                key={role.value}
                className={`cursor-pointer rounded-lg border p-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-300 ${
                  form.role === role.value ? 'border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600' : 'border-gray-300 hover:border-gray-400'
                }`}
              >
                <input
                  type="radio" name="role" value={role.value} className="sr-only"
                  checked={form.role === role.value} onChange={update}
                />
                <span className="block font-medium text-gray-900">{role.label}</span>
                <span className="mt-0.5 block text-gray-600">{role.description}</span>
              </label>
            ))}
          </div>
          {errors.role && <p id="role-error" className="mt-1 text-sm text-red-600">{errors.role}</p>}
        </fieldset>

        {form.role === 'coordinator' && (
          <fieldset
            role="radiogroup"
            aria-invalid={errors.coordinatorType ? 'true' : undefined}
            aria-describedby={errors.coordinatorType ? 'coordinatorType-error' : undefined}
          >
            <legend className="text-sm font-medium text-gray-800">Who do you coordinate for?</legend>
            <div className="mt-2 flex gap-4">
              {COORDINATOR_TYPES.map((type) => (
                <label key={type.value} className="flex items-center gap-2 text-sm text-gray-800">
                  <input
                    type="radio" name="coordinatorType" value={type.value}
                    checked={form.coordinatorType === type.value} onChange={update}
                    className="accent-emerald-700"
                  />
                  {type.label}
                </label>
              ))}
            </div>
            {errors.coordinatorType && (
              <p id="coordinatorType-error" className="mt-1 text-sm text-red-600">{errors.coordinatorType}</p>
            )}
          </fieldset>
        )}

        {NEEDS_VERIFICATION.includes(form.role) && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {verificationNote[form.role]} You can log in right away, and an admin will check your documents
            before you can use all features.
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-md bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? 'Creating account…' : 'Create account'}
        </button>
        </fieldset>
      </form>
    </AuthCard>
  )
}
