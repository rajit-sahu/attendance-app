import { Link } from 'react-router'
import { getDashboard, whoIsIn, type DashboardFigures, type WhoIsInRow } from '../api'
import { EmptyRow, ErrorNotice, Loading, PageHeader } from '../components/ui'
import { formatDateTime, formatHours, formatNumber } from '../format'
import { useLoad } from '../useLoad'

// `spotlight`: the one live figure marked with the Red Circle (Brand Book: use it to highlight key data).
const TILES: { key: keyof DashboardFigures; label: string; link?: string; tone?: string; spotlight?: boolean }[] = [
  { key: 'activeEmployees', label: 'Active employees', link: '/employees' },
  { key: 'checkedInNow', label: 'Checked in now', spotlight: true },
  { key: 'presentToday', label: 'Present today', link: '/reports' },
  { key: 'refusedToday', label: 'Refused attempts today', link: '/attendance?result=refused', tone: 'warn' },
  { key: 'missedCheckouts', label: 'Missed check-outs', link: '/reports', tone: 'warn' },
]

export function DashboardPage() {
  const figures = useLoad(getDashboard, '')
  const inNow = useLoad(whoIsIn, '')

  function refresh() {
    figures.reload()
    inNow.reload()
  }

  return (
    <>
      <PageHeader
        title="Dashboard"
        actions={
          <button type="button" className="btn btn-secondary" onClick={refresh} disabled={figures.loading || inNow.loading}>
            Refresh
          </button>
        }
      >
        Today's figures.
      </PageHeader>

      <ErrorNotice message={figures.error} />
      {figures.loading && !figures.data && <Loading />}
      {figures.data && (
        <section className="tiles" aria-label="Today's figures">
          {TILES.map((t) => {
            const value = formatNumber(figures.data?.[t.key])
            const body = (
              <>
                <span className="tile-value">{value === '' ? '–' : value}</span>
                <span className="tile-label">
                  {t.spotlight && <span className="red-dot" aria-hidden="true" />}
                  {t.label}
                </span>
              </>
            )
            return (
              <div key={t.key} className={`tile${t.tone === 'warn' && (figures.data?.[t.key] ?? 0) > 0 ? ' tile-warn' : ''}`}>
                {t.link ? (
                  <Link className="tile-inner" to={t.link}>
                    {body}
                  </Link>
                ) : (
                  <div className="tile-inner">{body}</div>
                )}
              </div>
            )
          })}
        </section>
      )}

      <section className="card">
        <h2>Who is in now</h2>
        <ErrorNotice message={inNow.error} />
        {inNow.loading && !inNow.data ? (
          <Loading />
        ) : (
          <WhoIsInTable rows={inNow.data ?? []} />
        )}
      </section>
    </>
  )
}

function WhoIsInTable({ rows }: { rows: WhoIsInRow[] }) {
  return (
    <div className="table-wrap">
      <table>
        <caption className="sr-only">Employees currently checked in</caption>
        <thead>
          <tr>
            <th scope="col">Code</th>
            <th scope="col">Employee</th>
            <th scope="col">Department</th>
            <th scope="col">Location</th>
            <th scope="col">Checked in (local time)</th>
            <th scope="col" className="num">
              Hours so far
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow colSpan={6}>Nobody is checked in right now.</EmptyRow>}
          {rows.map((r) => (
            <tr key={r.employeeCode}>
              <td>{r.employeeCode}</td>
              <td>{r.employeeName}</td>
              <td>{r.department ?? ''}</td>
              <td>{r.locationName ?? '–'}</td>
              <td title={r.checkInTime ? `Server time ${formatDateTime(r.checkInTime)} (your time)` : undefined}>
                {r.localTime || formatDateTime(r.checkInTime)}
              </td>
              <td className="num">{formatHours(r.hoursSoFar)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
