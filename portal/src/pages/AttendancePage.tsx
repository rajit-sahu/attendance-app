import { useSearchParams } from 'react-router'
import { listLocations, listPunches, PUNCHES_PATH, type PunchRow } from '../api'
import { FiltersBar } from '../components/FiltersBar'
import { Badge, EmptyRow, ErrorNotice, Loading, PageHeader } from '../components/ui'
import { readFilters, toQuery, toSearchParams } from '../filters'
import { formatDateTime, formatNumber, refusalLabel } from '../format'
import { useCsvDownload } from '../useCsvDownload'
import { useLoad } from '../useLoad'

export function AttendancePage() {
  const [params, setParams] = useSearchParams()
  const applied = readFilters(params)
  const query = toQuery(applied, true)
  const queryKey = JSON.stringify(query)

  const locations = useLoad(listLocations, '')
  const punches = useLoad(() => listPunches(query), queryKey)
  const csv = useCsvDownload()

  const rows = punches.data ?? []
  const refused = rows.filter((r) => r.result === 'refused').length
  const review = rows.filter((r) => r.needsReview).length

  return (
    <>
      <PageHeader title="Attendance">
        Every check-in and check-out attempt, including refused ones. Times are in each employee's local time.
      </PageHeader>

      <ErrorNotice message={locations.error} />
      <FiltersBar
        key={queryKey}
        applied={applied}
        locations={locations.data ?? []}
        showResult
        onApply={(f) => setParams(toSearchParams(f, true))}
      />

      <section className="card">
        <div className="card-header">
          <h2>
            Punch detail
            {punches.data && (
              <span className="heading-meta">
                {rows.length} punch{rows.length === 1 ? '' : 'es'} · {refused} refused · {review} need review
              </span>
            )}
          </h2>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={csv.busy}
            onClick={() => csv.run(PUNCHES_PATH, { ...query }, `punches_${applied.from}_to_${applied.to}.csv`)}
          >
            {csv.busy ? 'Preparing…' : 'Download CSV'}
          </button>
        </div>
        <ErrorNotice message={csv.error} />
        <ErrorNotice message={punches.error} />
        {punches.loading && !punches.data ? <Loading /> : <PunchTable rows={rows} />}
        {punches.loading && punches.data && <Loading what="Updating" />}
      </section>
    </>
  )
}

function PunchFlags({ row }: { row: PunchRow }) {
  return (
    <span className="badges">
      {row.isExempt && (
        <Badge tone="purple" title="Exempt check-in: no location read">
          Exempt
        </Badge>
      )}
      {row.isOffline && (
        <Badge tone="blue" title="Saved on the phone while offline and sent later">
          Offline
        </Badge>
      )}
      {row.isOffsite && (
        <Badge tone="amber" title="Check-out outside the geofence, allowed and flagged">
          Off-site
        </Badge>
      )}
      {row.needsReview && (
        <Badge tone="red" title="Needs HR review (e.g. offline punch held over 24 hours)">
          Needs review
        </Badge>
      )}
    </span>
  )
}

function PunchTable({ rows }: { rows: PunchRow[] }) {
  return (
    <div className="table-wrap">
      <table>
        <caption className="sr-only">Punch detail</caption>
        <thead>
          <tr>
            <th scope="col">Local time</th>
            <th scope="col">Employee</th>
            <th scope="col">Department</th>
            <th scope="col">Action</th>
            <th scope="col">Location</th>
            <th scope="col" className="num">
              Distance
            </th>
            <th scope="col" className="num">
              GPS accuracy
            </th>
            <th scope="col">Result</th>
            <th scope="col">Labels</th>
            <th scope="col">Device</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow colSpan={10}>No punches match these filters.</EmptyRow>}
          {rows.map((r) => (
            <tr key={r.id} className={r.result === 'refused' ? 'row-refused' : undefined}>
              <td className="nowrap" title={`Server time (your time zone): ${formatDateTime(r.serverTime)}`}>
                {r.localTime}
              </td>
              <td>
                <span className="code">{r.employeeCode}</span> {r.employeeName}
              </td>
              <td>{r.department ?? ''}</td>
              <td className="nowrap">{r.action === 'in' ? 'Check-in' : 'Check-out'}</td>
              <td>{r.locationName ?? (r.isExempt ? <span className="muted">Not recorded</span> : '–')}</td>
              <td className="num nowrap">{r.distanceM != null ? `${formatNumber(r.distanceM)} m` : ''}</td>
              <td className="num nowrap">{r.gpsAccuracyM != null ? `±${formatNumber(r.gpsAccuracyM)} m` : ''}</td>
              <td>
                {r.result === 'accepted' ? (
                  <Badge tone="green">Accepted</Badge>
                ) : (
                  <>
                    <Badge tone="red">Refused</Badge>
                    {r.refusalReason && <div className="small">{refusalLabel(r.refusalReason)}</div>}
                  </>
                )}
              </td>
              <td>
                <PunchFlags row={r} />
              </td>
              <td className="small mono" title={r.deviceId ?? undefined}>
                {shortId(r.deviceId)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function shortId(id: string | null): string {
  if (!id) return ''
  return id.length > 12 ? `${id.slice(0, 10)}…` : id
}
