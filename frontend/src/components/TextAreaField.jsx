// A labelled text box with its hint or error underneath, like FormField but for longer text.
export default function TextAreaField({ label, name, error, hint, ...textareaProps }) {
  const errorId = `${name}-error`
  const hintId = `${name}-hint`
  const describedBy = error ? errorId : hint ? hintId : undefined
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium text-gray-800">{label}</label>
      <textarea
        id={name}
        name={name}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`mt-1 block w-full rounded-md border px-3 py-2 text-gray-900 shadow-sm focus:outline-none focus:ring-2 disabled:bg-gray-100 ${
          error ? 'border-red-500 focus:ring-red-200' : 'border-gray-300 focus:border-emerald-600 focus:ring-emerald-100'
        }`}
        {...textareaProps}
      />
      {hint && !error && <p id={hintId} className="mt-1 text-xs text-gray-500">{hint}</p>}
      {error && <p id={errorId} className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  )
}
