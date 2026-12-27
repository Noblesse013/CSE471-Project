import { useState } from 'react'
import { api } from '../lib/api.js'
import {
  MAX_MENU_ITEMS, MAX_UNIT_PRICE, MENU_CATEGORIES, MENU_CATEGORY_LABELS,
  formatTaka, maxPortionPerGuest, plannedQuantityFor, roundMoney,
} from '../lib/events.js'
import { unitTakesDecimals, useFoodUnits } from '../lib/food.js'
import { CourseBar, MenuPots, MenuThali } from './FoodVisuals.jsx'

// The menu and budget (#10): every dish with its planned quantity, unit price and cost, the total,
// and a red warning when the total is over the event's budget. The host can add, edit and remove dishes.
//
// Saving sends the whole menu to PATCH /api/events/:id with the event's version, like the diet editor,
// so a change made in another tab isn't overwritten. The server works out the planned quantities again;
// the numbers shown while typing use the same rule, so they match what gets saved.

let nextRowId = 0
const rowId = () => `row-${(nextRowId += 1)}`

// Text fields for the editor. dietaryTags travel along unchanged (they're edited in the diets section).
function toRows(menu) {
  return menu.map((dish) => ({
    key: rowId(),
    name: dish.name,
    category: dish.category || 'main',
    portionPerGuest: String(dish.portionPerGuest),
    unit: dish.unit,
    unitPrice: String(dish.unitPrice || 0),
    dietaryTags: dish.dietaryTags || [],
  }))
}

const emptyRow = () => ({ key: rowId(), name: '', category: 'main', portionPerGuest: '', unit: '', unitPrice: '', dietaryTags: [] })

const MONEY = /^\d+(\.\d{1,2})?$/

// The same checks as the backend's readMenu(). Returns { [row key]: { field: message } }.
function validateRows(rows) {
  const errors = {}
  const seen = new Map()
  rows.forEach((row) => {
    const e = {}
    const name = row.name.trim()
    if (name.length < 2 || name.length > 80) e.name = 'Dish name must be 2 to 80 characters.'
    else if (seen.has(name.toLowerCase())) e.name = 'Two dishes have this name. Use a different one.'
    seen.set(name.toLowerCase(), true)
    if (!row.unit) e.unit = 'Choose a unit.'
    const portion = Number(row.portionPerGuest)
    if (row.portionPerGuest.trim() === '' || !Number.isFinite(portion) || portion <= 0) {
      e.portionPerGuest = 'Enter how much one guest gets, e.g. 0.3.'
    } else if (row.unit && portion > maxPortionPerGuest(row.unit)) {
      e.portionPerGuest = `At most ${maxPortionPerGuest(row.unit)} ${row.unit} per guest.`
    }
    // Fractions are fine for every unit (0.5 plate each = 1 plate per 2 guests); the total is rounded up.
    if (row.unitPrice.trim() !== '' && (!MONEY.test(row.unitPrice.trim()) || Number(row.unitPrice) > MAX_UNIT_PRICE)) {
      e.unitPrice = 'Enter a price in taka, e.g. 450 or 12.50.'
    }
    if (Object.keys(e).length) errors[row.key] = e
  })
  return errors
}

// "menu[2]: unitPrice must be …" -> the row and field it's about.
function rowErrorFrom(error, rows) {
  const match = /^menu\[(\d+)\]: (.*)$/s.exec(error.message || '')
  if (!match || !rows[Number(match[1])]) return null
  const text = match[2]
  const field = ['name', 'category', 'portionPerGuest', 'unit', 'unitPrice'].find((f) => new RegExp(`\\b${f}\\b`).test(text)) || 'name'
  return { [rows[Number(match[1])].key]: { [field]: text } }
}

export default function MenuBudget({ event, locked, onSaved }) {
  const { units, error: unitsError } = useFoodUnits()
  const [rows, setRows] = useState(null) // null = not editing
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)

  const headcount = event.foodPlan && event.foodPlan.headcount != null ? event.foodPlan.headcount : event.guestCount
  const unitLabel = (unit) => (units && units.find((u) => u.unit === unit)?.label) || unit

  // Planned quantity and cost for a row while typing (null until the row has enough to work it out).
  function preview(row) {
    const portion = Number(row.portionPerGuest)
    if (!row.unit || !units || !(portion > 0)) return null
    const quantity = plannedQuantityFor(portion, headcount, unitTakesDecimals(row.unit, units))
    const price = MONEY.test(row.unitPrice.trim()) ? Number(row.unitPrice) : row.unitPrice.trim() === '' ? 0 : null
    return { quantity, cost: price === null ? null : roundMoney(quantity * price) }
  }

  const savedTotal = roundMoney(event.menu.reduce((sum, dish) => sum + dish.plannedQuantity * (dish.unitPrice || 0), 0))
  const editingTotal = rows ? roundMoney(rows.reduce((sum, row) => sum + ((preview(row) || {}).cost || 0), 0)) : savedTotal
  const total = rows ? editingTotal : savedTotal

  function startEditing() {
    setRows(event.menu.length ? toRows(event.menu) : [emptyRow()])
    setErrors({})
    setMessage(null)
  }

  const updateRow = (key, field, value) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)))
    setErrors((current) => {
      if (!current[key]) return current
      const { [field]: _removed, ...rest } = current[key]
      return { ...current, [key]: rest }
    })
  }

  async function save() {
    const found = validateRows(rows)
    setErrors(found)
    setMessage(null)
    if (Object.keys(found).length) {
      setMessage({ text: 'Fix the highlighted dishes first.' })
      return
    }
    const menu = rows.map((row) => ({
      name: row.name.trim(),
      category: row.category,
      portionPerGuest: Number(row.portionPerGuest),
      unit: row.unit,
      unitPrice: row.unitPrice.trim() === '' ? 0 : Number(row.unitPrice),
      dietaryTags: row.dietaryTags,
    }))
    setSaving(true)
    try {
      const { data } = await api(`/api/events/${event._id}`, { method: 'PATCH', body: { menu, version: event.__v } })
      setRows(null)
      onSaved(data, menu.length ? `Menu saved: ${menu.length} ${menu.length === 1 ? 'dish' : 'dishes'}.` : 'Menu cleared.')
    } catch (error) {
      const rowError = rowErrorFrom(error, rows)
      if (rowError) setErrors(rowError)
      setMessage({
        text: error.code === 'EVENT_CHANGED' ? 'This event was changed somewhere else. Reload to see the latest version.' : error.message,
        reload: error.code === 'EVENT_CHANGED',
      })
    }
    setSaving(false)
  }

  const overBy = event.budget > 0 && total > event.budget ? roundMoney(total - event.budget) : 0

  return (
    <section className="mt-8" aria-labelledby="menu-budget-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="menu-budget-heading" className="text-lg font-semibold text-gray-900">Menu and budget</h2>
        {!locked && !rows && (
          <button
            type="button"
            onClick={startEditing}
            className="btn btn-secondary btn-sm"
          >
            {event.menu.length ? 'Edit menu' : 'Add dishes'}
          </button>
        )}
      </div>
      <p className="mt-1 text-sm text-gray-600">
        Quantities are planned for <strong>{headcount}</strong> {headcount === 1 ? 'guest' : 'guests'}.
        {' '}They change only when you accept a new food plan.
      </p>

      {!rows && (event.menu.length === 0 ? (
        <p className="mt-3 text-sm text-gray-600">No dishes yet. Add the menu to see its cost against your budget.</p>
      ) : (
        <>
        {/* The menu at a glance: on a thali, how much to cook of each, and where the money goes.
            The table under it has the exact numbers. */}
        <div className="card mt-3 space-y-6 p-5">
          <MenuThali menu={event.menu} unitLabel={unitLabel} />
          <div>
            <h3 className="text-sm font-bold text-ink">How much to cook</h3>
            <p className="text-xs text-gray-600">Each handi is filled against the biggest dish measured the same way.</p>
            <div className="mt-3"><MenuPots menu={event.menu} unitLabel={unitLabel} /></div>
          </div>
          <CourseBar menu={event.menu} title="Food cost by course" />
        </div>
        <div className="card mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Dish</th>
                <th scope="col" className="px-4 py-2 font-medium">Per guest</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">Planned</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">Unit price</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {event.menu.map((dish) => (
                <tr key={dish._id || dish.name}>
                  <td className="px-4 py-2">
                    <span className="font-medium text-gray-900">{dish.name}</span>
                    <span className="block text-xs text-gray-500">{MENU_CATEGORY_LABELS[dish.category] || dish.category}</span>
                  </td>
                  <td className="px-4 py-2 text-gray-700">{dish.portionPerGuest} {unitLabel(dish.unit)}</td>
                  <td className="px-4 py-2 text-right text-gray-900">{dish.plannedQuantity} {unitLabel(dish.unit)}</td>
                  <td className="px-4 py-2 text-right text-gray-700">{formatTaka(dish.unitPrice || 0)}</td>
                  <td className="px-4 py-2 text-right text-gray-900">{formatTaka(roundMoney(dish.plannedQuantity * (dish.unitPrice || 0)))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      ))}

      {rows && (
        <fieldset disabled={saving} className="mt-3 space-y-3">
          {unitsError && <p role="alert" className="text-sm text-red-700">Couldn&apos;t load the unit list: {unitsError.message}</p>}
          {rows.map((row, index) => {
            const e = errors[row.key] || {}
            const p = preview(row)
            const id = (field) => `${row.key}-${field}`
            return (
              <div key={row.key} className="card p-4" aria-label={`Dish ${index + 1}`} role="group">
                <div className="grid gap-3 sm:grid-cols-6">
                  <Field id={id('name')} label="Dish" error={e.name} className="sm:col-span-3">
                    <input
                      id={id('name')} value={row.name} maxLength={80}
                      onChange={(ev) => updateRow(row.key, 'name', ev.target.value)} {...invalid(e.name, id('name'))} className={inputClass(e.name)}
                    />
                  </Field>
                  <Field id={id('category')} label="Category" className="sm:col-span-3">
                    <select id={id('category')} value={row.category} onChange={(ev) => updateRow(row.key, 'category', ev.target.value)} className={inputClass()}>
                      {MENU_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </Field>
                  <Field id={id('portionPerGuest')} label="Per guest" error={e.portionPerGuest} className="sm:col-span-2">
                    <input
                      id={id('portionPerGuest')} type="number" inputMode="decimal" min="0" step="any" value={row.portionPerGuest}
                      onChange={(ev) => updateRow(row.key, 'portionPerGuest', ev.target.value)} {...invalid(e.portionPerGuest, id('portionPerGuest'))}
                      className={inputClass(e.portionPerGuest)}
                    />
                  </Field>
                  <Field id={id('unit')} label="Unit" error={e.unit} className="sm:col-span-2">
                    <select
                      id={id('unit')} value={row.unit} onChange={(ev) => updateRow(row.key, 'unit', ev.target.value)}
                      {...invalid(e.unit, id('unit'))} className={inputClass(e.unit)}
                    >
                      <option value="" disabled>Choose…</option>
                      {(units || []).map((u) => <option key={u.unit} value={u.unit}>{u.label}</option>)}
                    </select>
                  </Field>
                  <Field id={id('unitPrice')} label="Price per unit (৳)" error={e.unitPrice} className="sm:col-span-2">
                    <input
                      id={id('unitPrice')} type="number" inputMode="decimal" min="0" step="0.01" value={row.unitPrice}
                      onChange={(ev) => updateRow(row.key, 'unitPrice', ev.target.value)} {...invalid(e.unitPrice, id('unitPrice'))}
                      className={inputClass(e.unitPrice)}
                    />
                  </Field>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="text-gray-600" aria-live="polite">
                    {p ? <>Planned: <strong className="text-gray-900">{p.quantity} {unitLabel(row.unit)}</strong> · Cost: <strong className="text-gray-900">{p.cost === null ? '—' : formatTaka(p.cost)}</strong></> : 'Enter the portion and unit to see the planned amount.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}
                    className="text-red-700 hover:underline"
                    aria-label={`Remove dish ${index + 1}${row.name.trim() ? ` (${row.name.trim()})` : ''}`}
                  >
                    Remove
                  </button>
                </div>
              </div>
            )
          })}
          {rows.length === 0 && <p className="text-sm text-gray-600">All dishes removed. Saving will clear the menu.</p>}
          {rows.length < MAX_MENU_ITEMS && (
            <button type="button" onClick={() => setRows((current) => [...current, emptyRow()])} className="link text-sm">
              + Add dish
            </button>
          )}
        </fieldset>
      )}

      <div className="card mt-4 px-4 py-3">
        <dl className="grid grid-cols-2 gap-y-1 text-sm">
          <dt className="text-gray-600">{rows ? 'Total (while editing)' : 'Total food cost'}</dt>
          <dd className="text-right font-semibold text-gray-900" aria-live="polite">{formatTaka(total)}</dd>
          <dt className="text-gray-600">Budget</dt>
          <dd className="text-right text-gray-900">{formatTaka(event.budget)}</dd>
        </dl>
        {overBy > 0 ? (
          <p role="alert" className="alert alert-error mt-2">
            Over budget by {formatTaka(overBy)}
          </p>
        ) : event.budget > 0 && total > 0 ? (
          <p className="mt-2 text-sm text-emerald-700">{formatTaka(roundMoney(event.budget - total))} left in the budget</p>
        ) : null}
        <p className="mt-1 text-xs text-gray-500">The total covers food only; other expenses are tracked separately.</p>
      </div>

      {rows && (
        <div className="mt-3 space-y-2">
          {message && (
            <p role="alert" className="alert alert-error">
              {message.text}
              {message.reload && (
                <button type="button" onClick={() => window.location.reload()} className="ml-2 font-medium underline">Reload</button>
              )}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button" onClick={save} disabled={saving || !units}
              className="btn btn-primary"
            >
              {saving ? 'Saving…' : 'Save menu'}
            </button>
            <button
              type="button" onClick={() => setRows(null)} disabled={saving}
              className="btn btn-secondary disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function Field({ id, label, error, className = '', children }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-xs font-medium text-gray-700">{label}</label>
      <div className="mt-1">{children}</div>
      {error && <p id={`${id}-error`} className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  )
}

const invalid = (error, id) => (error ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {})

function inputClass(error) {
  return `block w-full rounded-md border bg-white px-2.5 py-1.5 text-sm text-gray-900 shadow-sm focus:outline-none focus:ring-2 disabled:bg-gray-100 ${
    error ? 'border-red-500 focus:ring-red-200' : 'border-gray-300 focus:border-emerald-600 focus:ring-emerald-100'
  }`
}
