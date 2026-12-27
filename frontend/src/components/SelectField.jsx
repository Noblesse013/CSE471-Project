// A labelled <select> with its error message underneath (the select version of FormField).
export default function SelectField({ label, name, error, options, placeholder, ...selectProps }) {
  const errorId = `${name}-error`
  return (
    <div>
      <label htmlFor={name} className="label">{label}</label>
      <select
        id={name}
        name={name}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className="input mt-1.5"
        {...selectProps}
      >
        {placeholder && <option value="" disabled>{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {error && <p id={errorId} className="field-error">{error}</p>}
    </div>
  )
}
