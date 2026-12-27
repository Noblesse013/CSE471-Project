// A labelled input with its hint or error message underneath, both linked to the input for screen readers.
export default function FormField({ label, name, error, hint, ...inputProps }) {
  const errorId = `${name}-error`
  const hintId = `${name}-hint`
  const describedBy = error ? errorId : hint ? hintId : undefined
  return (
    <div>
      <label htmlFor={name} className="label">{label}</label>
      <input
        id={name}
        name={name}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className="input mt-1.5"
        {...inputProps}
      />
      {hint && !error && <p id={hintId} className="hint">{hint}</p>}
      {error && <p id={errorId} className="field-error">{error}</p>}
    </div>
  )
}
