import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { errorMessage, listLocations, updateLocation, type Location } from '../api'
import { AllFencesMap } from '../components/maps'
import { Badge, EmptyRow, ErrorNotice, Loading, PageHeader, SuccessNotice } from '../components/ui'
import { orderedLocations } from '../filters'
import { LOCATION_TYPE_LABELS, OFFSITE_RULE_SHORT } from '../format'
import { fenceSummary } from '../geo'
import { useLoad } from '../useLoad'
import { toLocationInput } from './locationForm'

export function LocationsPage() {
  const nav = useLocation()
  const flash = (nav.state as { flash?: string } | null)?.flash ?? null
  const locations = useLoad(listLocations, '')
  const [showInactive, setShowInactive] = useState(true)
  const [message, setMessage] = useState<string | null>(flash)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const navigate = useNavigate()

  // Drop the one-off message from history so a reload doesn't show it again.
  useEffect(() => {
    if (nav.state) navigate(nav.pathname + nav.search, { replace: true, state: null })
  }, [nav.state, nav.pathname, nav.search, navigate])

  const all = useMemo(() => locations.data ?? [], [locations.data])
  const names = useMemo(() => new Map(all.map((l) => [l.id, l.name])), [all])
  const visible = showInactive ? all : all.filter((l) => l.isActive)

  async function toggleActive(loc: Location) {
    const verb = loc.isActive ? 'Deactivate' : 'Reactivate'
    const note = loc.isActive ? '\n\nEmployees can no longer check in there. Its history is kept.' : ''
    if (!window.confirm(`${verb} ${loc.name} (${loc.code})?${note}`)) return
    setBusyId(loc.id)
    setError(null)
    setMessage(null)
    try {
      const saved = await updateLocation(loc.id, { ...toLocationInput(loc), isActive: !loc.isActive })
      locations.setData((rows) => rows?.map((r) => (r.id === saved.id ? saved : r)))
      setMessage(`${saved.name} is now ${saved.isActive ? 'active' : 'inactive'}.`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      <PageHeader
        title="Locations"
        actions={
          <Link className="btn" to="/locations/new">
            Add location
          </Link>
        }
      >
        Offices, factories and sites, each with its own geofence. Locations are never deleted; deactivate them instead.
      </PageHeader>

      <SuccessNotice message={message} />
      <ErrorNotice message={error} />
      <ErrorNotice message={locations.error} />

      {locations.loading && !locations.data && <Loading />}

      {locations.data && (
        <>
          <section className="card">
            <div className="card-header">
              <h2>All geofences</h2>
              <label className="checkbox">
                <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
                Show inactive locations
              </label>
            </div>
            <p className="muted small">Every fence on one map, so overlaps and gaps are easy to spot. Click a fence for details.</p>
            <AllFencesMap locations={visible} locationNames={names} />
          </section>

          <section className="card">
            <h2>
              All locations <span className="heading-meta">{all.length} total</span>
            </h2>
            <div className="table-wrap">
              <table>
                <caption className="sr-only">Locations</caption>
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Name</th>
                    <th scope="col">Type</th>
                    <th scope="col">City / country</th>
                    <th scope="col">Time zone</th>
                    <th scope="col">Geofence</th>
                    <th scope="col">GPS limit</th>
                    <th scope="col">Off-site check-out</th>
                    <th scope="col">Shift start</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 && <EmptyRow colSpan={11}>No locations yet. Add the first one.</EmptyRow>}
                  {orderedLocations(visible).map(({ loc, depth }) => (
                    <tr key={loc.id} className={loc.isActive ? undefined : 'row-inactive'}>
                      <td className="code">{loc.code}</td>
                      <td>
                        {depth > 0 && (
                          <span className="site-indent" aria-hidden="true">
                            ↳{' '}
                          </span>
                        )}
                        <Link to={`/locations/${loc.id}`}>{loc.name}</Link>
                        {loc.parentLocationId && (
                          <div className="small muted">Site of {names.get(loc.parentLocationId) ?? 'unknown location'}</div>
                        )}
                      </td>
                      <td>{LOCATION_TYPE_LABELS[loc.type] ?? loc.type}</td>
                      <td>{[loc.city, loc.country].filter(Boolean).join(', ')}</td>
                      <td>{loc.timezone}</td>
                      <td className="nowrap">{fenceSummary(loc)}</td>
                      <td className="nowrap">±{loc.maxGpsAccuracyM} m</td>
                      <td>{OFFSITE_RULE_SHORT[loc.offsiteCheckoutRule] ?? loc.offsiteCheckoutRule}</td>
                      <td className="nowrap">
                        {loc.shiftStartTime ? `${loc.shiftStartTime} (+${loc.graceMinutes} min)` : '–'}
                      </td>
                      <td>{loc.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="grey">Inactive</Badge>}</td>
                      <td className="actions">
                        <Link className="btn btn-small btn-secondary" to={`/locations/${loc.id}`}>
                          Edit
                        </Link>
                        <button
                          type="button"
                          className="btn btn-small btn-secondary"
                          disabled={busyId === loc.id}
                          onClick={() => toggleActive(loc)}
                        >
                          {loc.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  )
}
