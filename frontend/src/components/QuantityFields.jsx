import FormField from './FormField.jsx'
import SelectField from './SelectField.jsx'
import { unitTakesDecimals } from '../lib/food.js'

// "How much?" and "Unit", side by side, used by the food post and food request forms.
// `units` is the list from useFoodUnits() (null while it loads).
export default function QuantityFields({ label, values, errors, onChange, units, unitsError }) {
  const unitLabel = (units && units.find((item) => item.unit === values.unit)?.label) || values.unit
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          label={label} name="quantity" type="number" inputMode="decimal" min="0" step="any"
          value={values.quantity} onChange={onChange} error={errors.quantity}
        />
        <SelectField
          label="Unit" name="unit" value={values.unit} onChange={onChange} error={errors.unit}
          options={(units || []).map((item) => ({ value: item.unit, label: item.label }))}
          disabled={!units}
        />
      </div>
      {unitsError && <p className="text-sm text-red-600">Couldn&apos;t load the units: {unitsError.message}</p>}
      {units && !unitTakesDecimals(values.unit, units) && (
        <p className="-mt-3 text-xs text-gray-500">{unitLabel} is counted in whole numbers.</p>
      )}
    </>
  )
}
