import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { listEmployees, listLocations, type AttendanceMode, type EmployeeStatus } from '../api'
import { Badge, EmptyRow, ErrorNotice, Field, Loading, PageHeader, SuccessNotice } from '../components/ui'
import { EMPLOYEE_STATUS_LABELS, MODE_LABELS } from '../format'
import { useLoad } from '../useLoad'

export function EmployeesPage() {
  const nav = useLocation()
  const navigate = useNavigate()
  const [flash] = useState<string | null>(() => (nav.state as { flash?: string } | null)?.flash ?? null)
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [mode, setMode] = useState<'' | AttendanceMode>('')
  const [status, setStatus] = useState<'' | EmployeeStatus>('')

  // Drop the one-off message from history so a reload doesn't show it again.
  useEffect(() => {
    if (nav.state) navigate(nav.pathname + nav.search, { replace: true, state: null })
  }, [nav.state, nav.pathname, nav.search, navigate])

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const employees = useLoad(() => listEmployees(debounced), debounced)
  const locations = useLoad(listLocations, '')
  const locationNames = useMemo(
    () => new Map((locations.data ?? []).map((l) => [l.id, l.name])),
    [locations.data],
  )

  const rows = (employees.data ?? []).filter((e) => (!mode || e.attendanceMode === mode) && (!status || e.status === status))

  return (
    <>
      <PageHeader
        title="Employees"
        actions={
          <Link className="btn" to="/employees/new">
            Add employee
          </Link>
        }
      >
        Attendance mode, assigned locations, PIN and registered phone for each employee.
      </PageHeader>

      <SuccessNotice message={flash} />

      <section className="card filters">
        <div className="form-grid">
          <Field label="Search" hint="Code, name, email or department">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employees" />
          </Field>
          <Field label="Attendance mode">
            <select value={mode} onChange={(e) => setMode(e.target.value as '' | AttendanceMode)}>
              <option value="">All modes</option>
              {Object.entries(MODE_LABELS).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value as '' | EmployeeStatus)}>
              <option value="">All statuses</option>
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
        <h2>
          Employees
          {employees.data && (
            <span className="heading-meta">
              {rows.length} shown{rows.length !== employees.data.length ? ` of ${employees.data.length}` : ''}
            </span>
          )}
        </h2>
        <ErrorNotice message={employees.error} />
        <ErrorNotice message={locations.error} />
        {employees.loading && !employees.data ? (
          <Loading />
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Employees</caption>
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Name</th>
                  <th scope="col">Department</th>
                  <th scope="col">Primary location</th>
                  <th scope="col">Mode</th>
                  <th scope="col">Status</th>
                  <th scope="col">PIN</th>
                  <th scope="col">Phone</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <EmptyRow colSpan={9}>{debounced || mode || status ? 'No employees match.' : 'No employees yet.'}</EmptyRow>
                )}
                {rows.map((e) => (
                  <tr key={e.id} className={e.status === 'exited' ? 'row-inactive' : undefined}>
                    <td className="code">{e.employeeCode}</td>
                    <td>
                      <Link to={`/employees/${e.id}`}>{e.name}</Link>
                      {e.email && <div className="small muted">{e.email}</div>}
                    </td>
                    <td>{e.department ?? ''}</td>
                    <td>
                      {e.primaryLocationId ? (locationNames.get(e.primaryLocationId) ?? '…') : '–'}
                      {e.extraLocationIds.length > 0 && (
                        <div className="small muted">+{e.extraLocationIds.length} more</div>
                      )}
                    </td>
                    <td>
                      {e.attendanceMode === 'exempt' ? (
                        <Badge tone="purple">{MODE_LABELS.exempt}</Badge>
                      ) : (
                        MODE_LABELS[e.attendanceMode]
                      )}
                    </td>
                    <td>
                      <Badge tone={e.status === 'active' ? 'green' : e.status === 'on_leave' ? 'amber' : 'grey'}>
                        {EMPLOYEE_STATUS_LABELS[e.status]}
                      </Badge>
                    </td>
                    <td className="nowrap">{e.hasPin ? 'Set' : <span className="text-warn">Not set</span>}</td>
                    <td>{e.registeredDeviceId ? 'Registered' : <span className="muted">None</span>}</td>
                    <td className="actions">
                      <Link className="btn btn-small btn-secondary" to={`/employees/${e.id}`}>
                        Edit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {employees.loading && employees.data && <Loading what="Searching" />}
      </section>
    </>
  )
}
