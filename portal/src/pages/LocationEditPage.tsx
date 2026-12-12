import { useMemo, useState, type ClipboardEvent, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  createLocation,
  errorMessage,
  listLocations,
  updateLocation,
  type FenceType,
  type Location,
  type LocationType,
  type OffsiteCheckoutRule,
} from '../api'
import { LocationOptions } from '../components/LocationOptions'
import { FenceEditorMap, MapLegend, type FocusRequest } from '../components/maps'
import { ErrorNotice, Field, InfoNotice, Loading, PageHeader } from '../components/ui'
import { browserTimeZone, LOCATION_TYPE_LABELS, OFFSITE_RULE_LABELS, timeZones } from '../format'
import { MAX_RADIUS_M, MIN_RADIUS_M, parseLatLngPair, type LatLng } from '../geo'
import { useLoad } from '../useLoad'
import {
  buildLocationInput,
  emptyLocationForm,
  formCentre,
  formFromLocation,
  formRadius,
  radiusError,
  withCoordinatePair,
  type LocationFormState,
} from './locationForm'

export function LocationEditPage() {
  const { id } = useParams()
  const locations = useLoad(listLocations, '')
  const existing = id ? locations.data?.find((l) => l.id === id) : undefined

  return (
    <>
      <PageHeader title={id ? (existing ? `Edit ${existing.name}` : 'Edit location') : 'Add location'}>
        <Link to="/locations">← All locations</Link>
      </PageHeader>
      <ErrorNotice message={locations.error} />
      {locations.loading && !locations.data && <Loading />}
      {locations.data && id && !existing && <ErrorNotice message="That location was not found." />}
      {locations.data && (!id || existing) && (
        <LocationEditor key={id ?? 'new'} existing={existing ?? null} all={locations.data} />
      )}
    </>
  )
}

const TIME_ZONES = timeZones()

function LocationEditor({ existing, all }: { existing: Location | null; all: Location[] }) {
  const navigate = useNavigate()
  const [form, setForm] = useState<LocationFormState>(() => (existing ? formFromLocation(existing) : emptyLocationForm()))
  const [focus, setFocus] = useState<FocusRequest | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [coordsEdited, setCoordsEdited] = useState(false)

  const others = useMemo(() => all.filter((l) => l.id !== existing?.id), [all, existing])
  const hasSites = existing ? all.some((l) => l.parentLocationId === existing.id) : false
  const centre = formCentre(form)
  const radius = formRadius(form)
  const rErr = form.fenceType === 'circle' ? radiusError(form) : null

  function set<K extends keyof LocationFormState>(key: K, value: LocationFormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  function focusOn(p: LatLng) {
    setFocus((prev) => ({ centre: p, radiusM: formRadius(form), seq: (prev?.seq ?? 0) + 1 }))
  }

  function applyPair(pair: LatLng) {
    setForm((f) => ({ ...f, lat: String(pair.lat), lng: String(pair.lng) }))
    focusOn(pair)
  }

  function onCoordinateChange(which: 'lat' | 'lng', value: string) {
    set(which, value)
    setCoordsEdited(true)
  }

  /** A "lat, lng" pair pasted (e.g. from Google Maps) into either box fills both. */
  function onCoordinatePaste(e: ClipboardEvent<HTMLInputElement>) {
    const pair = parseLatLngPair(e.clipboardData.getData('text'))
    if (pair) {
      e.preventDefault()
      applyPair(pair)
    }
  }

  /** On leaving the box: split a typed pair, or move the map to the typed point. */
  function onCoordinateBlur(which: 'lat' | 'lng') {
    const pair = parseLatLngPair(form[which])
    if (pair) applyPair(pair)
    else if (coordsEdited && centre) focusOn(centre)
    setCoordsEdited(false)
  }

  function onMapClick(p: LatLng) {
    if (form.fenceType === 'circle') {
      setForm((f) => ({ ...f, lat: String(p.lat), lng: String(p.lng) }))
    } else {
      setForm((f) => ({ ...f, ring: [...f.ring, p] }))
    }
  }

  function onParentChange(parentId: string) {
    const parent = all.find((l) => l.id === parentId)
    setForm((f) => {
      const next = { ...f, parentLocationId: parentId }
      // A new site usually shares its parent's country, city and time zone.
      if (!existing && parent) {
        if (!f.country.trim()) next.country = parent.country
        if (!f.city.trim() && parent.city) next.city = parent.city
        if (!f.timezone.trim() || f.timezone === browserTimeZone()) next.timezone = parent.timezone
      }
      return next
    })
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    const built = buildLocationInput(withCoordinatePair(form))
    if ('errors' in built) {
      setErrors(built.errors)
      return
    }
    setErrors([])
    setSaving(true)
    try {
      const saved = existing ? await updateLocation(existing.id, built.input) : await createLocation(built.input)
      navigate('/locations', {
        state: { flash: `${existing ? 'Saved' : 'Added'} ${saved.name} (${saved.code}).` },
      })
    } catch (err) {
      setErrors([errorMessage(err)])
      setSaving(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <section className="card">
        <h2>Details</h2>
        <div className="form-grid">
          <Field label="Code" required hint="Unique, e.g. HO-RUH">
            <input value={form.code} onChange={(e) => set('code', e.target.value)} required maxLength={40} />
          </Field>
          <Field label="Name" required>
            <input value={form.name} onChange={(e) => set('name', e.target.value)} required />
          </Field>
          <Field label="Type">
            <select value={form.type} onChange={(e) => set('type', e.target.value as LocationType)}>
              {Object.entries(LOCATION_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Parent location"
            hint={hasSites ? 'This location has sites under it, so it stays top-level.' : 'Blank for a top-level location; set for a site.'}
          >
            <select value={form.parentLocationId} onChange={(e) => onParentChange(e.target.value)} disabled={hasSites}>
              <option value="">None (top-level location)</option>
              <LocationOptions locations={others} exclude={(l) => l.parentLocationId !== null} />
            </select>
          </Field>
          <Field label="Country" required hint="e.g. SA">
            <input value={form.country} onChange={(e) => set('country', e.target.value)} required />
          </Field>
          <Field label="City">
            <input value={form.city} onChange={(e) => set('city', e.target.value)} />
          </Field>
          <Field label="Address" wide>
            <input value={form.address} onChange={(e) => set('address', e.target.value)} />
          </Field>
          <Field label="Time zone" required hint="Times are shown in this zone, e.g. Asia/Riyadh">
            <input
              value={form.timezone}
              onChange={(e) => set('timezone', e.target.value)}
              list="time-zones"
              required
              autoComplete="off"
            />
          </Field>
          <datalist id="time-zones">
            {TIME_ZONES.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </div>
      </section>

      <section className="card">
        <h2>Geofence</h2>
        {existing && (
          <InfoNotice>
            Geofence changes are logged. Past attendance is always judged against the fence that was in force at the time.
          </InfoNotice>
        )}
        <fieldset className="radio-row">
          <legend>Fence shape</legend>
          {(['circle', 'polygon'] as FenceType[]).map((t) => (
            <label key={t} className="checkbox">
              <input type="radio" name="fenceType" value={t} checked={form.fenceType === t} onChange={() => set('fenceType', t)} />
              {t === 'circle' ? 'Circle (centre and radius)' : 'Polygon (drawn on the map)'}
            </label>
          ))}
        </fieldset>

        {form.fenceType === 'circle' ? (
          <>
            <p className="muted small">
              Click the map to drop the centre pin (you can also drag it), or type the coordinates. You can paste a
              "lat, lng" pair copied from Google Maps into either box. Zoom the map with its + and − buttons.
            </p>
            <div className="form-grid">
              <Field label="Latitude" required>
                <input
                  inputMode="decimal"
                  value={form.lat}
                  onChange={(e) => onCoordinateChange('lat', e.target.value)}
                  onBlur={() => onCoordinateBlur('lat')}
                  onPaste={onCoordinatePaste}
                  placeholder="24.713552"
                  autoComplete="off"
                />
              </Field>
              <Field label="Longitude" required>
                <input
                  inputMode="decimal"
                  value={form.lng}
                  onChange={(e) => onCoordinateChange('lng', e.target.value)}
                  onBlur={() => onCoordinateBlur('lng')}
                  onPaste={onCoordinatePaste}
                  placeholder="46.675296"
                  autoComplete="off"
                />
              </Field>
              <Field
                label="Radius (m)"
                required
                hint={rErr ?? 'Suggested 100 to 200 m for offices, 300 to 500 m for factories.'}
              >
                <input
                  type="number"
                  min={MIN_RADIUS_M}
                  max={MAX_RADIUS_M}
                  step={1}
                  value={form.radius}
                  onChange={(e) => set('radius', e.target.value)}
                  aria-invalid={rErr ? true : undefined}
                />
              </Field>
              <Field label="Adjust radius">
                <input
                  type="range"
                  min={MIN_RADIUS_M}
                  max={MAX_RADIUS_M}
                  step={10}
                  value={radius != null ? Math.min(Math.max(radius, MIN_RADIUS_M), MAX_RADIUS_M) : 150}
                  onChange={(e) => set('radius', e.target.value)}
                />
              </Field>
            </div>
            {centre && (
              <div className="button-row">
                <button type="button" className="btn btn-secondary btn-small" onClick={() => focusOn(centre)}>
                  Centre map on the pin
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="muted small">
              Click the map to add the corners of the fence in order. The shape closes itself; at least 3 points. Zoom
              the map with its + and − buttons.
            </p>
            <div className="button-row">
              <span className="muted">
                {form.ring.length} point{form.ring.length === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={form.ring.length === 0}
                onClick={() => set('ring', form.ring.slice(0, -1))}
              >
                Undo last point
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={form.ring.length === 0}
                onClick={() => {
                  if (window.confirm('Remove all polygon points?')) set('ring', [])
                }}
              >
                Clear
              </button>
            </div>
          </>
        )}

        <div className="map-block">
          <FenceEditorMap
            fenceType={form.fenceType}
            centre={centre}
            radiusM={radius}
            ring={form.ring}
            onMapClick={onMapClick}
            onCentreDrag={(p) => setForm((f) => ({ ...f, lat: String(p.lat), lng: String(p.lng) }))}
            others={others}
            focus={focus}
            initialLocation={existing}
          />
          <p className="muted small">
            The orange shape is this location's fence. Other locations' fences are shown for comparison.
          </p>
          <MapLegend />
        </div>
      </section>

      <section className="card">
        <h2>Check-in rules</h2>
        <div className="form-grid">
          <Field label="GPS accuracy limit (m)" required hint="Readings less accurate than this are refused. Usually 50.">
            <input
              type="number"
              min={1}
              step={1}
              value={form.maxGpsAccuracyM}
              onChange={(e) => set('maxGpsAccuracyM', e.target.value)}
            />
          </Field>
          <Field label="Off-site check-out">
            <select
              value={form.offsiteCheckoutRule}
              onChange={(e) => set('offsiteCheckoutRule', e.target.value as OffsiteCheckoutRule)}
            >
              {Object.entries(OFFSITE_RULE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Shift start time" hint="Optional; used for late arrivals.">
            <input type="time" value={form.shiftStartTime} onChange={(e) => set('shiftStartTime', e.target.value)} />
          </Field>
          <Field label="Grace period (minutes)">
            <input
              type="number"
              min={0}
              step={1}
              value={form.graceMinutes}
              onChange={(e) => set('graceMinutes', e.target.value)}
            />
          </Field>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
          Active (inactive locations can't be used for check-in; their history is kept)
        </label>
      </section>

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
          {saving ? 'Saving…' : existing ? 'Save changes' : 'Add location'}
        </button>
        <Link className="btn btn-secondary" to="/locations">
          Cancel
        </Link>
      </div>
    </form>
  )
}
