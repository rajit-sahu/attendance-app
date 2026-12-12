import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  createEmployee,
  errorMessage,
  listEmployees,
  listLocations,
  resetDevice,
  setPin,
  updateEmployee,
  type AttendanceMode,
  type Employee,
  type EmployeeInput,
  type EmployeeStatus,
  type Location,
} from '../api'
import { LocationOptions } from '../components/LocationOptions'
import { Badge, ErrorNotice, Field, InfoNotice, Loading, PageHeader, SuccessNotice } from '../components/ui'
import { orderedLocations } from '../filters'
import { blankToNull, browserTimeZone, EMPLOYEE_STATUS_LABELS, MODE_HELP, MODE_LABELS, timeZones } from '../format'
import { useLoad } from '../useLoad'

const PIN_PATTERN = /^\d{4,8}$/
const TIME_ZONES = timeZones()

export function EmployeeEditPage() {
  const { id } = useParams()
  const employees = useLoad(() => (id ? listEmployees() : Promise.resolve([] as Employee[])), id ?? '')
  const locations = useLoad(listLocations, '')
  const existing = id ? employees.data?.find((e) => e.id === id) : undefined
  const ready = locations.data && employees.data

  return (
    <>
      <PageHeader title={id ? (existing ? `${existing.name} (${existing.employeeCode})` : 'Edit employee') : 'Add employee'}>
        <Link to="/employees">← All employees</Link>
      </PageHeader>
      <ErrorNotice message={employees.error} />
      <ErrorNotice message={locations.error} />
      {!ready && !employees.error && !locations.error && <Loading />}
      {ready && id && !existing && <ErrorNotice message="That employee was not found." />}
      {ready && (!id || existing) && (
        <>
          {existing && <DeviceAndPin initial={existing} />}
          <EmployeeEditor key={id ?? 'new'} existing={existing ?? null} locations={locations.data ?? []} />
        </>
      )}
    </>
  )
}

interface EmployeeFormState {
  employeeCode: string
  name: string
  email: string
  mobile: string
  department: string
  designation: string
  legalEntity: string
  country: string
  timezone: string
  primaryLocationId: string
  extraLocationIds: string[]
  attendanceMode: AttendanceMode
  status: EmployeeStatus
  pin: string
}

function formFromEmployee(e: Employee | null): EmployeeFormState {
  return {
    employeeCode: e?.employeeCode ?? '',
    name: e?.name ?? '',
    email: e?.email ?? '',
    mobile: e?.mobile ?? '',
    department: e?.department ?? '',
    designation: e?.designation ?? '',
    legalEntity: e?.legalEntity ?? '',
    country: e?.country ?? '',
    timezone: e?.timezone ?? browserTimeZone(),
    primaryLocationId: e?.primaryLocationId ?? '',
    extraLocationIds: e?.extraLocationIds ?? [],
    attendanceMode: e?.attendanceMode ?? 'onsite',
    status: e?.status ?? 'active',
    pin: '',
  }
}

function EmployeeEditor({ existing, locations }: { existing: Employee | null; locations: Location[] }) {
  const navigate = useNavigate()
  const [form, setForm] = useState<EmployeeFormState>(() => formFromEmployee(existing))
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [locFilter, setLocFilter] = useState('')

  const byId = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations])

  function set<K extends keyof EmployeeFormState>(key: K, value: EmployeeFormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  function onPrimaryChange(locId: string) {
    const loc = byId.get(locId)
    setForm((f) => {
      const next = {
        ...f,
        primaryLocationId: locId,
        extraLocationIds: f.extraLocationIds.filter((x) => x !== locId),
      }
      // New employees usually work in their primary location's time zone and country.
      if (!existing && loc) {
        if (!f.timezone.trim() || f.timezone === browserTimeZone()) next.timezone = loc.timezone
        if (!f.country.trim()) next.country = loc.country
      }
      return next
    })
  }

  function toggleExtra(locId: string, on: boolean) {
    setForm((f) => ({
      ...f,
      extraLocationIds: on ? [...f.extraLocationIds, locId] : f.extraLocationIds.filter((x) => x !== locId),
    }))
  }

  // The primary location stays in the list (checked, disabled) so sites still appear under their parent.
  const extraChoices = orderedLocations(locations).filter(({ loc }) => {
    const q = locFilter.trim().toLowerCase()
    if (!q) return true
    return loc.name.toLowerCase().includes(q) || loc.code.toLowerCase().includes(q)
  })

  const assignedCount = (form.primaryLocationId ? 1 : 0) + form.extraLocationIds.length
  const inactiveAssigned = [form.primaryLocationId, ...form.extraLocationIds]
    .map((x) => byId.get(x))
    .filter((l): l is Location => !!l && !l.isActive)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const problems: string[] = []
    if (!form.employeeCode.trim()) problems.push('Enter the employee ID.')
    if (!form.name.trim()) problems.push('Enter the name.')
    if (!form.timezone.trim()) problems.push('Choose a time zone.')
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) problems.push('Enter a valid email address.')
    if (!existing && form.pin && !PIN_PATTERN.test(form.pin)) problems.push('The PIN must be 4 to 8 digits.')
    if (problems.length) {
      setErrors(problems)
      return
    }

    const input: EmployeeInput = {
      employeeCode: form.employeeCode.trim(),
      name: form.name.trim(),
      email: blankToNull(form.email),
      mobile: blankToNull(form.mobile),
      department: blankToNull(form.department),
      designation: blankToNull(form.designation),
      legalEntity: blankToNull(form.legalEntity),
      country: blankToNull(form.country),
      timezone: form.timezone.trim(),
      primaryLocationId: form.primaryLocationId || null,
      extraLocationIds: form.extraLocationIds.filter((x) => x !== form.primaryLocationId),
      attendanceMode: form.attendanceMode,
      status: form.status,
    }
    if (!existing && form.pin) input.pin = form.pin

    setErrors([])
    setSaving(true)
    try {
      const saved = existing ? await updateEmployee(existing.id, input) : await createEmployee(input)
      navigate('/employees', {
        state: { flash: `${existing ? 'Saved' : 'Added'} ${saved.name} (${saved.employeeCode}).` },
      })
    } catch (err) {
      setErrors([errorMessage(err)])
      setSaving(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <section className="card">
        <h2>Profile</h2>
        <div className="form-grid">
          <Field label="Employee ID" required hint="The same ID as in Adrenalin, e.g. E001">
            <input value={form.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} required />
          </Field>
          <Field label="Name" required>
            <input value={form.name} onChange={(e) => set('name', e.target.value)} required />
          </Field>
          <Field label="Work email">
            <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
          </Field>
          <Field label="Mobile number">
            <input type="tel" value={form.mobile} onChange={(e) => set('mobile', e.target.value)} />
          </Field>
          <Field label="Department">
            <input value={form.department} onChange={(e) => set('department', e.target.value)} />
          </Field>
          <Field label="Designation">
            <input value={form.designation} onChange={(e) => set('designation', e.target.value)} />
          </Field>
          <Field label="Legal entity">
            <input value={form.legalEntity} onChange={(e) => set('legalEntity', e.target.value)} />
          </Field>
          <Field label="Country">
            <input value={form.country} onChange={(e) => set('country', e.target.value)} />
          </Field>
          <Field label="Time zone" required hint="e.g. Asia/Riyadh">
            <input
              value={form.timezone}
              onChange={(e) => set('timezone', e.target.value)}
              list="employee-time-zones"
              autoComplete="off"
              required
            />
          </Field>
          <datalist id="employee-time-zones">
            {TIME_ZONES.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
          <Field label="Status" hint="Exited staff can't sign in; their history is kept.">
            <select value={form.status} onChange={(e) => set('status', e.target.value as EmployeeStatus)}>
              {Object.entries(EMPLOYEE_STATUS_LABELS).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      <section className="card">
        <h2>Attendance mode and locations</h2>
        <fieldset className="radio-stack">
          <legend>Attendance mode</legend>
          {(Object.keys(MODE_LABELS) as AttendanceMode[]).map((m) => (
            <label key={m} className="checkbox">
              <input
                type="radio"
                name="attendanceMode"
                value={m}
                checked={form.attendanceMode === m}
                onChange={() => set('attendanceMode', m)}
              />
              <span>
                <strong>{MODE_LABELS[m]}</strong> <span className="muted">{MODE_HELP[m]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {form.attendanceMode === 'exempt' && (
          <InfoNotice>
            Exempt mode works together with an exemption record (reason and dates).{' '}
            <Link to="/exemptions">Manage exemptions</Link>.
          </InfoNotice>
        )}

        <div className="form-grid">
          <Field label="Primary location">
            <select value={form.primaryLocationId} onChange={(e) => onPrimaryChange(e.target.value)}>
              <option value="">None</option>
              <LocationOptions locations={locations} />
            </select>
          </Field>
        </div>

        <fieldset className="checkbox-list-wrap">
          <legend>Additional allowed locations ({form.extraLocationIds.length} selected)</legend>
          <p className="muted small">The employee can check in at the primary location or any of these.</p>
          <input
            type="search"
            className="checkbox-list-filter"
            aria-label="Filter locations"
            placeholder="Filter locations"
            value={locFilter}
            onChange={(e) => setLocFilter(e.target.value)}
          />
          <div className="checkbox-list">
            {extraChoices.length === 0 && <p className="muted small">No locations match.</p>}
            {extraChoices.map(({ loc, depth }) => {
              const isPrimary = loc.id === form.primaryLocationId
              return (
                <label key={loc.id} className={`checkbox${depth ? ' indent' : ''}`}>
                  <input
                    type="checkbox"
                    checked={isPrimary || form.extraLocationIds.includes(loc.id)}
                    disabled={isPrimary}
                    onChange={(e) => toggleExtra(loc.id, e.target.checked)}
                  />
                  {loc.name} ({loc.code})
                  {isPrimary && <span className="muted"> (primary location)</span>}
                  {!loc.isActive && <span className="muted"> [inactive]</span>}
                </label>
              )
            })}
          </div>
        </fieldset>

        {form.attendanceMode !== 'exempt' && assignedCount === 0 && (
          <p className="text-warn">
            No location assigned: this employee's check-ins will be refused until a location is set.
          </p>
        )}
        {form.attendanceMode === 'multisite' && assignedCount === 1 && (
          <p className="muted">Multi-site employees usually have more than one location.</p>
        )}
        {inactiveAssigned.length > 0 && (
          <p className="text-warn">
            Inactive location(s) assigned: {inactiveAssigned.map((l) => l.name).join(', ')}. They can't be used for check-in.
          </p>
        )}
      </section>

      {!existing && (
        <section className="card">
          <h2>Sign-in PIN</h2>
          <div className="form-grid">
            <Field label="PIN (optional)" hint="4 to 8 digits. The employee uses it with their ID to sign in to the app. You can also set it later.">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                value={form.pin}
                onChange={(e) => set('pin', e.target.value.replace(/\D/g, ''))}
              />
            </Field>
          </div>
        </section>
      )}

      {errors.length > 0 && (
        <div className="notice notice-error" role="alert">
          {errors.length === 1 ? (
            errors[0]
          ) : (
            <ul>
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="button-row sticky-actions">
        <button type="submit" className="btn" disabled={saving}>
          {saving ? 'Saving…' : existing ? 'Save changes' : 'Add employee'}
        </button>
        <Link className="btn btn-secondary" to="/employees">
          Cancel
        </Link>
      </div>
    </form>
  )
}

/** Registered phone and PIN: separate actions that take effect immediately. */
function DeviceAndPin({ initial }: { initial: Employee }) {
  const [employee, setEmployee] = useState(initial)
  const [pin, setPinValue] = useState('')
  const [busy, setBusy] = useState<'device' | 'pin' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onResetDevice() {
    const ok = window.confirm(
      `Reset the registered phone for ${employee.name} (${employee.employeeCode})?\n\n` +
        'The current phone stops working for check-in. The next phone they sign in on becomes their registered phone.',
    )
    if (!ok) return
    setBusy('device')
    setError(null)
    setMessage(null)
    try {
      setEmployee(await resetDevice(employee.id))
      setMessage('Registered phone cleared. The employee can now sign in on a new phone.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function onSetPin(e: FormEvent) {
    e.preventDefault()
    if (!PIN_PATTERN.test(pin)) {
      setError('The PIN must be 4 to 8 digits.')
      setMessage(null)
      return
    }
    setBusy('pin')
    setError(null)
    setMessage(null)
    try {
      await setPin(employee.id, pin)
      setEmployee((x) => ({ ...x, hasPin: true }))
      setPinValue('')
      setMessage('PIN set. Give it to the employee privately.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="card">
      <h2>Phone and PIN</h2>
      <SuccessNotice message={message} />
      <ErrorNotice message={error} />
      <div className="split">
        <div>
          <h3>Registered phone</h3>
          <p>
            {employee.registeredDeviceId ? (
              <>
                <Badge tone="green">Registered</Badge>{' '}
                <span className="small mono" title="Device ID">
                  {employee.registeredDeviceId}
                </span>
              </>
            ) : (
              <>
                <Badge tone="grey">None</Badge> <span className="muted small">The next phone they sign in on is registered.</span>
              </>
            )}
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onResetDevice}
            disabled={busy !== null || !employee.registeredDeviceId}
          >
            {busy === 'device' ? 'Resetting…' : 'Reset device'}
          </button>
        </div>
        <form onSubmit={onSetPin} noValidate>
          <h3>Sign-in PIN</h3>
          <p>{employee.hasPin ? <Badge tone="green">PIN set</Badge> : <Badge tone="amber">No PIN</Badge>}</p>
          <div className="inline-form">
            <Field label={employee.hasPin ? 'New PIN' : 'PIN'} hint="4 to 8 digits">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                value={pin}
                onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
            <button type="submit" className="btn btn-secondary" disabled={busy !== null}>
              {busy === 'pin' ? 'Saving…' : 'Set PIN'}
            </button>
          </div>
        </form>
      </div>
    </section>
  )
}
