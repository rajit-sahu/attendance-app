import { useSearchParams } from 'react-router'
import { dailyRegister, DAILY_REGISTER_PATH, listLocations, type DailyRegisterRow, type RegisterStatus } from '../api'
import { FiltersBar } from '../components/FiltersBar'
import { Badge, EmptyRow, ErrorNotice, Loading, PageHeader, type BadgeTone } from '../components/ui'
import { readFilters, toQuery, toSearchParams } from '../filters'
import { formatHours, REGISTER_STATUS_LABELS } from '../format'
import { useCsvDownload } from '../useCsvDownload'
import { useLoad } from '../useLoad'

const STATUS_TONE: Record<RegisterStatus, BadgeTone> = {
  present: 'green',
  absent: 'grey',
  missed_checkout: 'amber',
  exempt: 'purple',
}

export function ReportsPage() {
  const [params, setParams] = useSearchParams()
  const applied = readFilters(params)
  const query = toQuery(applied, false)
  const queryKey = JSON.stringify(query)

  const locations = useLoad(listLocations, '')
  const register = useLoad(() => dailyRegister(query), queryKey)
  const csv = useCsvDownload()

  const rows = register.data ?? []
  const counts = rows.reduce<Record<RegisterStatus, number>>(
    (acc, r) => {
      acc[r.status] = (acc[r.status] ?? 0) + 1
      return acc
    },
    { present: 0, absent: 0, missed_checkout: 0, exempt: 0 },
  )

  return (
    <>
      <PageHeader title="Reports">
        Daily attendance register: one row per active employee per day. Times are in each employee's local time.
      </PageHeader>

      <ErrorNotice message={locations.error} />
      <FiltersBar
        key={queryKey}
        applied={applied}
        locations={locations.data ?? []}
        showResult={false}
        onApply={(f) => setParams(toSearchParams(f, false))}
      />

      <section className="card">
        <div className="card-header">
          <h2>
            Daily attendance register
            {register.data && (
              <span className="heading-meta">
                {rows.length} row{rows.length === 1 ? '' : 's'} · {counts.present} present · {counts.absent} absent ·{' '}
                {counts.missed_checkout} missed check-out · {counts.exempt} exempt
              </span>
            )}
          </h2>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={csv.busy}
            onClick={() =>
              csv.run(DAILY_REGISTER_PATH, { ...query }, `daily-register_${applied.from}_to_${applied.to}.csv`)
            }
          >
            {csv.busy ? 'Preparing…' : 'Download CSV'}
          </button>
        </div>
        <ErrorNotice message={csv.error} />
        <ErrorNotice message={register.error} />
        {register.loading && !register.data ? <Loading /> : <RegisterTable rows={rows} />}
        {register.loading && register.data && <Loading what="Updating" />}
      </section>
    </>
  )
}

function RegisterTable({ rows }: { rows: DailyRegisterRow[] }) {
  return (
    <div className="table-wrap">
      <table>
        <caption className="sr-only">Daily attendance register</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Employee</th>
            <th scope="col">Department</th>
            <th scope="col">Location</th>
            <th scope="col">First check-in</th>
            <th scope="col">Last check-out</th>
            <th scope="col" className="num">
              Hours worked
            </th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow colSpan={8}>No rows for these filters.</EmptyRow>}
          {rows.map((r) => (
            <tr key={`${r.date}-${r.employeeCode}`}>
              <td className="nowrap">{r.date}</td>
              <td>
                <span className="code">{r.employeeCode}</span> {r.employeeName}
              </td>
              <td>{r.department ?? ''}</td>
              <td>{r.locationName ?? ''}</td>
              <td>{r.firstIn ?? ''}</td>
              <td>{r.lastOut ?? ''}</td>
              <td className="num">{formatHours(r.hoursWorked)}</td>
              <td>
                <Badge tone={STATUS_TONE[r.status] ?? 'grey'}>{REGISTER_STATUS_LABELS[r.status] ?? r.status}</Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
