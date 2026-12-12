import { useState, type FormEvent } from 'react'
import type { Location } from '../api'
import type { FilterValues } from '../filters'
import { todayIso } from '../format'
import { LocationOptions } from './LocationOptions'
import { ErrorNotice, Field } from './ui'

/**
 * Filters for attendance and reports. Holds a draft until "Apply" is pressed.
 * Give it a `key` that changes when the applied filters change, to reset the draft.
 */
export function FiltersBar({
  applied,
  locations,
  showResult,
  onApply,
}: {
  applied: FilterValues
  locations: Location[]
  showResult: boolean
  onApply: (f: FilterValues) => void
}) {
  const [draft, setDraft] = useState<FilterValues>(applied)
  const [error, setError] = useState<string | null>(null)

  function set<K extends keyof FilterValues>(key: K, value: FilterValues[K]) {
    setDraft((d) => ({ ...d, [key]: value }))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!draft.from || !draft.to) {
      setError('Choose both a start and an end date.')
      return
    }
    if (draft.from > draft.to) {
      setError('The start date must be on or before the end date.')
      return
    }
    setError(null)
    onApply(draft)
  }

  function reset() {
    const today = todayIso()
    const cleared: FilterValues = { from: today, to: today, employeeCode: '', department: '', locationId: '', result: '' }
    setDraft(cleared)
    setError(null)
    onApply(cleared)
  }

  return (
    <form className="card filters" onSubmit={submit} aria-label="Filters">
      <div className="form-grid">
        <Field label="From">
          <input type="date" value={draft.from} onChange={(e) => set('from', e.target.value)} required />
        </Field>
        <Field label="To">
          <input type="date" value={draft.to} onChange={(e) => set('to', e.target.value)} required />
        </Field>
        <Field label="Employee code">
          <input value={draft.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} placeholder="Any" />
        </Field>
        <Field label="Department">
          <input value={draft.department} onChange={(e) => set('department', e.target.value)} placeholder="Any" />
        </Field>
        <Field label="Location">
          <select value={draft.locationId} onChange={(e) => set('locationId', e.target.value)}>
            <option value="">All locations</option>
            <LocationOptions locations={locations} />
          </select>
        </Field>
        {showResult && (
          <Field label="Result">
            <select value={draft.result} onChange={(e) => set('result', e.target.value as FilterValues['result'])}>
              <option value="">Accepted and refused</option>
              <option value="accepted">Accepted only</option>
              <option value="refused">Refused only</option>
            </select>
          </Field>
        )}
      </div>
      <ErrorNotice message={error} />
      <div className="button-row">
        <button type="submit" className="btn">
          Apply filters
        </button>
        <button type="button" className="btn btn-secondary" onClick={reset}>
          Reset to today
        </button>
      </div>
    </form>
  )
}
