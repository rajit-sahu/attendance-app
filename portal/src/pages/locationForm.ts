// Form state for adding/editing a location, and conversion to the API body.
import type { FenceType, Location, LocationInput, LocationType, OffsiteCheckoutRule } from '../api'
import { blankToNull, browserTimeZone } from '../format'
import {
  isValidLat,
  isValidLng,
  MAX_RADIUS_M,
  MIN_RADIUS_M,
  parseCoordinate,
  polygonFromRing,
  parseLatLngPair,
  ringFromPolygon,
  type LatLng,
} from '../geo'

export interface LocationFormState {
  code: string
  name: string
  type: LocationType
  parentLocationId: string
  country: string
  city: string
  address: string
  timezone: string
  fenceType: FenceType
  lat: string
  lng: string
  radius: string
  ring: LatLng[]
  maxGpsAccuracyM: string
  offsiteCheckoutRule: OffsiteCheckoutRule
  shiftStartTime: string
  graceMinutes: string
  isActive: boolean
}

export function emptyLocationForm(): LocationFormState {
  return {
    code: '',
    name: '',
    type: 'office',
    parentLocationId: '',
    country: '',
    city: '',
    address: '',
    timezone: browserTimeZone(),
    fenceType: 'circle',
    lat: '',
    lng: '',
    radius: '150',
    ring: [],
    maxGpsAccuracyM: '50',
    offsiteCheckoutRule: 'block',
    shiftStartTime: '',
    graceMinutes: '10',
    isActive: true,
  }
}

export function formFromLocation(loc: Location): LocationFormState {
  return {
    code: loc.code,
    name: loc.name,
    type: loc.type,
    parentLocationId: loc.parentLocationId ?? '',
    country: loc.country ?? '',
    city: loc.city ?? '',
    address: loc.address ?? '',
    timezone: loc.timezone,
    fenceType: loc.fenceType,
    lat: loc.centreLat != null ? String(loc.centreLat) : '',
    lng: loc.centreLng != null ? String(loc.centreLng) : '',
    radius: loc.radiusM != null ? String(loc.radiusM) : '150',
    ring: ringFromPolygon(loc.polygon),
    maxGpsAccuracyM: String(loc.maxGpsAccuracyM ?? 50),
    offsiteCheckoutRule: loc.offsiteCheckoutRule,
    shiftStartTime: loc.shiftStartTime ? loc.shiftStartTime.slice(0, 5) : '',
    graceMinutes: String(loc.graceMinutes ?? 0),
    isActive: loc.isActive,
  }
}

/** A saved location as a PUT body (everything but `id`). */
export function toLocationInput(loc: Location): LocationInput {
  const { id: _id, ...rest } = loc
  void _id
  return rest
}

function parseWhole(s: string): number | null {
  const t = s.trim()
  if (!/^\d+$/.test(t)) return null
  return Number(t)
}

/** Centre from the form, or null if lat/lng are not both valid. */
export function formCentre(f: LocationFormState): LatLng | null {
  const lat = parseCoordinate(f.lat)
  const lng = parseCoordinate(f.lng)
  if (lat === null || lng === null || !isValidLat(lat) || !isValidLng(lng)) return null
  return { lat, lng }
}

/** If a "lat, lng" pair was typed into either box, split it into both. */
export function withCoordinatePair(f: LocationFormState): LocationFormState {
  const pair = parseLatLngPair(f.lat) ?? parseLatLngPair(f.lng)
  return pair ? { ...f, lat: String(pair.lat), lng: String(pair.lng) } : f
}

export function formRadius(f: LocationFormState): number | null {
  return parseWhole(f.radius)
}

export function radiusError(f: LocationFormState): string | null {
  const r = formRadius(f)
  if (r === null) return 'Enter the radius in whole metres.'
  if (r < MIN_RADIUS_M || r > MAX_RADIUS_M) return `Radius must be ${MIN_RADIUS_M} to ${MAX_RADIUS_M} m.`
  return null
}

/** Validate and build the API body. Returns a list of problems, or the body. */
export function buildLocationInput(f: LocationFormState): { errors: string[] } | { input: LocationInput } {
  const errors: string[] = []
  if (!f.code.trim()) errors.push('Enter a code (e.g. HO-RUH).')
  if (!f.name.trim()) errors.push('Enter a name.')
  if (!f.country.trim()) errors.push('Enter the country.')
  if (!f.timezone.trim()) errors.push('Choose a time zone.')

  let centreLat: number | null = null
  let centreLng: number | null = null
  let radiusM: number | null = null
  let polygon: LocationInput['polygon'] = null

  if (f.fenceType === 'circle') {
    const c = formCentre(f)
    if (!c) errors.push('Set the fence centre: click the map, or enter latitude and longitude.')
    else {
      centreLat = c.lat
      centreLng = c.lng
    }
    const rErr = radiusError(f)
    if (rErr) errors.push(rErr)
    else radiusM = formRadius(f)
  } else {
    if (f.ring.length < 3) errors.push('A polygon fence needs at least 3 points. Click the map to add them.')
    else polygon = polygonFromRing(f.ring)
  }

  const maxGps = parseWhole(f.maxGpsAccuracyM)
  if (maxGps === null || maxGps < 1) errors.push('GPS accuracy limit must be a whole number of metres.')
  const grace = parseWhole(f.graceMinutes)
  if (grace === null) errors.push('Grace period must be a whole number of minutes (0 or more).')

  if (errors.length) return { errors }

  return {
    input: {
      code: f.code.trim(),
      name: f.name.trim(),
      type: f.type,
      parentLocationId: f.parentLocationId || null,
      country: f.country.trim(),
      city: blankToNull(f.city),
      address: blankToNull(f.address),
      timezone: f.timezone.trim(),
      fenceType: f.fenceType,
      centreLat,
      centreLng,
      radiusM,
      polygon,
      maxGpsAccuracyM: maxGps!,
      offsiteCheckoutRule: f.offsiteCheckoutRule,
      shiftStartTime: f.shiftStartTime || null,
      graceMinutes: grace!,
      isActive: f.isActive,
    },
  }
}
