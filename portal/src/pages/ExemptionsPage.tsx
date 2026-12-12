import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import {
  createExemption,
  endExemption,
  errorMessage,
  listEmployees,
  listExemptions,
  type Employee,
  type Exemption,
  type ExemptionReason,
} from '../api'
import { Badge, EmptyRow, ErrorNotice, Field, InfoNotice, Loading, PageHeader, SuccessNotice, type BadgeTone } from '../components/ui'
import { EXEMPTION_REASON_LABELS, formatDateTime, MODE_LABELS, todayIso } from '../format'
import { useLoad } from '../useLoad'

type Effective = 'current' | 'upcoming' | 'expired' | 'ended'

const EFFECTIVE_LABEL: Record<Effective, string> = {
  current: 'Current',
  upcoming: 'Starts later',
  expired: 'Expired',
  ended: 'Ended',
}

const EFFECTIVE_TONE: Record<Effective, BadgeTone> = {
  current: 'green',
  upcoming: 'blue',
  expired: 'grey',
  ended: 'grey',
}

function effectiveStatus(x: Exemption, today: string): Effective {
  if (x.status === 'ended') return 'ended'
  if (x.endDate && x.endDate < today) return 'expired'
  if (x.startDate > today) return 'upcoming'
  return 'current'
}

export function ExemptionsPage() {
  const exemptions = useLoad(listExemptions, '')
  const employees = useLoad(() => listEmployees(), '')
  const [showEnded, setShowEnded] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const today = todayIso()

  const employeesById = useMemo(() => new Map((employees.data ?? []).map((e) => [e.id, e])), [employees.data])
  const all = exemptions.data ?? []
  const rows = showEnded ? all : all.filter((x) => {
    const s = effectiveStatus(x, today)
    return s === 'current' || s === 'upcoming'
  })

  async function onEnd(x: Exemption) {
    if (!window.confirm(`End the exemption for ${x.employeeName} (${x.employeeCode}) now?\n\nTheir check-ins will need to be inside a geofence again.`)) return
    setBusyId(x.id)
    setError(null)
    setMessage(null)
    try {
      const saved = await endExemption(x.id)
      exemptions.setData((list) => list?.map((r) => (r.id === saved.id ? saved : r)))
      setMessage(`Exemption for ${saved.employeeName} ended.`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  function onCreated(x: Exemption) {
    exemptions.setData((list) => [x, ...(list ?? [])])
    setError(null)
    setMessage(`Exemption granted to ${x.employeeName} (${x.employeeCode}).`)
  }

  return (
    <>
      <PageHeader title="Exemptions">
        Geofence exemptions for remote work, business travel, field roles and other reasons.
      </PageHeader>

      <InfoNotice>
        <strong>Exemptions only apply to employees whose attendance mode is Exempt.</strong> Set the mode on the employee's
        page. Exempt check-ins never read or store the phone's location and are labelled "Exempt" in every report.
        Temporary exemptions end automatically after their end date.
      </InfoNotice>

      <SuccessNotice message={message} />
      <ErrorNotice message={error} />

      <NewExemptionForm employees={employees.data ?? []} employeesError={employees.error} onCreated={onCreated} />

      <section className="card">
        <div className="card-header">
          <h2>
            {showEnded ? 'All exemptions' : 'Current and upcoming exemptions'}
            {exemptions.data && <span className="heading-meta">{rows.length} shown</span>}
          </h2>
          <label className="checkbox">
            <input type="checkbox" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} />
            Include ended and expired
          </label>
        </div>
        <ErrorNotice message={exemptions.error} />
        {exemptions.loading && !exemptions.data ? (
          <Loading />
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Exemptions</caption>
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Start</th>
                  <th scope="col">End (expiry)</th>
                  <th scope="col">Status</th>
                  <th scope="col">Approved by</th>
                  <th scope="col">Granted</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <EmptyRow colSpan={8}>{showEnded ? 'No exemptions yet.' : 'No current exemptions.'}</EmptyRow>
                )}
                {rows.map((x) => {
                  const eff = effectiveStatus(x, today)
                  const emp = employeesById.get(x.employeeId)
                  const notExemptMode = emp && emp.attendanceMode !== 'exempt' && (eff === 'current' || eff === 'upcoming')
                  return (
                    <tr key={x.id} className={eff === 'ended' || eff === 'expired' ? 'row-inactive' : undefined}>
                      <td>
                        <span className="code">{x.employeeCode}</span>{' '}
                        <Link to={`/employees/${x.employeeId}`}>{x.employeeName}</Link>
                        {notExemptMode && (
                          <div className="small text-warn">
                            Mode is {MODE_LABELS[emp.attendanceMode]}, so this exemption does not apply.
                          </div>
                        )}
                      </td>
                      <td>{EXEMPTION_REASON_LABELS[x.reason] ?? x.reason}</td>
                      <td className="nowrap">{x.startDate}</td>
                      <td className="nowrap">{x.endDate ?? <span className="muted">No end date</span>}</td>
                      <td>
                        <Badge tone={EFFECTIVE_TONE[eff]}>{EFFECTIVE_LABEL[eff]}</Badge>
                      </td>
                      <td>{x.approvedBy}</td>
                      <td className="nowrap">{formatDateTime(x.createdAt)}</td>
                      <td className="actions">
                        {(eff === 'current' || eff === 'upcoming') && (
                          <button
                            type="button"
                            className="btn btn-small btn-secondary"
                            disabled={busyId === x.id}
                            onClick={() => onEnd(x)}
                          >
                            {busyId === x.id ? 'Ending…' : 'End now'}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

function NewExemptionForm({
  employees,
  employeesError,
  onCreated,
}: {
  employees: Employee[]
  employeesError: string | null
  onCreated: (x: Exemption) => void
}) {
  const [find, setFind] = useState('')
  const [employeeId, setEmployeeId] = useState('')
  const [reason, setReason] = useState<ExemptionReason>('remote_work')
  const [startDate, setStartDate] = useState(todayIso())
  const [endDate, setEndDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const q = find.trim().toLowerCase()
  const choices = employees
    .filter((e) => e.status !== 'exited')
    .filter((e) => !q || e.employeeCode.toLowerCase().includes(q) || e.name.toLowerCase().includes(q) || e.id === employeeId)
    .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode))
    .slice(0, 300)
  const selected = employees.find((e) => e.id === employeeId)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!employeeId) return setError('Choose an employee.')
    if (!startDate) return setError('Choose a start date.')
    if (endDate && endDate < startDate) return setError('The end date must be on or after the start date.')
    setError(null)
    setSaving(true)
    try {
      const created = await createExemption({ employeeId, reason, startDate, endDate: endDate || null })
      onCreated(created)
      setEmployeeId('')
      setFind('')
      setEndDate('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="card" onSubmit={onSubmit} noValidate aria-labelledby="new-exemption">
      <h2 id="new-exemption">Grant an exemption</h2>
      <ErrorNotice message={employeesError} />
      <div className="form-grid">
        <Field label="Find employee" hint="Type a code or name to narrow the list">
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="e.g. E003" />
        </Field>
        <Field label="Employee" required>
          <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
            <option value="">Choose…</option>
            {choices.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.employeeCode} — {emp.name}
                {emp.attendanceMode === 'exempt' ? '' : ` (${MODE_LABELS[emp.attendanceMode]} mode)`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reason" required>
          <select value={reason} onChange={(e) => setReason(e.target.value as ExemptionReason)}>
            {Object.entries(EXEMPTION_REASON_LABELS).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Start date" required>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
        </Field>
        <Field label="End date" hint="Optional. Leave blank for no end date.">
          <input type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
      </div>
      {selected && selected.attendanceMode !== 'exempt' && (
        <p className="text-warn">
          {selected.name}'s attendance mode is {MODE_LABELS[selected.attendanceMode]}, so this exemption won't apply until
          their mode is set to Exempt on <Link to={`/employees/${selected.id}`}>their employee page</Link>.
        </p>
      )}
      <ErrorNotice message={error} />
      <div className="button-row">
        <button type="submit" className="btn" disabled={saving}>
          {saving ? 'Saving…' : 'Grant exemption'}
        </button>
      </div>
    </form>
  )
}
