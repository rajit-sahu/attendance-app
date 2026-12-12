import { useState } from 'react'
import { listAudit, type AuditRow } from '../api'
import { EmptyRow, ErrorNotice, Field, Loading, PageHeader } from '../components/ui'
import { formatDateTime } from '../format'
import { useLoad } from '../useLoad'

const LIMITS = [200, 500, 1000]

export function AuditPage() {
  const [limit, setLimit] = useState(200)
  const [filter, setFilter] = useState('')
  const audit = useLoad(() => listAudit(limit), String(limit))

  const q = filter.trim().toLowerCase()
  const rows = (audit.data ?? []).filter(
    (r) =>
      !q ||
      [r.userEmail, r.action, r.entity, r.entityId].some((v) => (v ?? '').toLowerCase().includes(q)),
  )

  return (
    <>
      <PageHeader
        title="Audit log"
        actions={
          <button type="button" className="btn btn-secondary" onClick={audit.reload} disabled={audit.loading}>
            Refresh
          </button>
        }
      >
        Every change made in the portal: who, when, and the old and new values. Newest first.
      </PageHeader>

      <section className="card filters">
        <div className="form-grid">
          <Field label="Filter" hint="User, action, entity or ID">
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </Field>
          <Field label="Show the latest">
            <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {LIMITS.map((n) => (
                <option key={n} value={n}>
                  {n} entries
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      <section className="card">
        <ErrorNotice message={audit.error} />
        {audit.loading && !audit.data ? (
          <Loading />
        ) : (
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Audit log</caption>
              <thead>
                <tr>
                  <th scope="col">When (your time)</th>
                  <th scope="col">User</th>
                  <th scope="col">Action</th>
                  <th scope="col">Entity</th>
                  <th scope="col">Changes</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && <EmptyRow colSpan={5}>No entries.</EmptyRow>}
                {rows.map((r, i) => (
                  <tr key={`${r.at}-${i}`}>
                    <td className="nowrap">{formatDateTime(r.at)}</td>
                    <td>{r.userEmail ?? <span className="muted">system</span>}</td>
                    <td>{r.action}</td>
                    <td>
                      {r.entity}
                      {r.entityId && (
                        <div className="small mono muted" title={r.entityId}>
                          {r.entityId}
                        </div>
                      )}
                    </td>
                    <td>
                      <Changes row={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

function show(v: unknown): string {
  if (v === undefined) return '—'
  if (v === null) return 'null'
  if (typeof v === 'string') return v
  return JSON.stringify(v)
}

function Changes({ row }: { row: AuditRow }) {
  const oldV = row.oldValues ?? {}
  const newV = row.newValues ?? {}
  const keys = Array.from(new Set([...Object.keys(oldV), ...Object.keys(newV)]))
  const changed = keys.filter((k) => JSON.stringify(oldV[k]) !== JSON.stringify(newV[k]))

  if (!row.oldValues && !row.newValues) return <span className="muted">—</span>

  // Show only changed fields for updates; all fields for creates.
  const list = row.oldValues ? changed : keys
  return (
    <details className="changes">
      <summary>
        {row.oldValues ? `${changed.length} field${changed.length === 1 ? '' : 's'} changed` : 'New values'}
        {list.length > 0 && <span className="muted small"> ({list.slice(0, 4).join(', ')}{list.length > 4 ? ', …' : ''})</span>}
      </summary>
      <table className="changes-table">
        <thead>
          <tr>
            <th scope="col">Field</th>
            {row.oldValues && <th scope="col">Old</th>}
            <th scope="col">New</th>
          </tr>
        </thead>
        <tbody>
          {list.map((k) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              {row.oldValues && <td className="mono">{show(oldV[k])}</td>}
              <td className="mono">{show(newV[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}
