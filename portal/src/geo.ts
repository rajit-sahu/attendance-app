// Coordinate helpers for geofences (no map library code here).
import type { GeoJsonPolygon, Location } from './api'

export interface LatLng {
  lat: number
  lng: number
}

export const MIN_RADIUS_M = 30
export const MAX_RADIUS_M = 3000

export function isValidLat(n: number): boolean {
  return Number.isFinite(n) && n >= -90 && n <= 90
}

export function isValidLng(n: number): boolean {
  return Number.isFinite(n) && n >= -180 && n <= 180
}

/** Parse one decimal coordinate; null if blank or not a number. */
export function parseCoordinate(s: string): number | null {
  const t = s.trim()
  if (t === '' || !/^[-+]?\d+(\.\d+)?$/.test(t)) return null
  return Number(t)
}

const PAIR = /^\s*\(?\s*([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)\s*\)?\s*$/

/**
 * Parse a "lat, lng" pair as copied from Google Maps (e.g. "24.713552, 46.675296").
 * Returns null unless the text holds two numbers in valid ranges.
 */
export function parseLatLngPair(s: string): LatLng | null {
  const m = PAIR.exec(s)
  if (!m) return null
  const lat = Number(m[1])
  const lng = Number(m[2])
  if (!isValidLat(lat) || !isValidLng(lng)) return null
  return { lat, lng }
}

/** Round to 6 decimals (about 0.1 m). */
export function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6
}

/** GeoJSON polygon -> list of vertices, without the closing duplicate. */
export function ringFromPolygon(p: GeoJsonPolygon | null | undefined): LatLng[] {
  const outer = p?.coordinates?.[0]
  if (!outer) return []
  const pts = outer.map(([lng, lat]) => ({ lat, lng }))
  if (pts.length > 1) {
    const a = pts[0]
    const b = pts[pts.length - 1]
    if (a.lat === b.lat && a.lng === b.lng) pts.pop()
  }
  return pts
}

/** Vertices -> closed GeoJSON polygon ([lng, lat] positions). */
export function polygonFromRing(ring: LatLng[]): GeoJsonPolygon {
  const coords: [number, number][] = ring.map((p) => [p.lng, p.lat])
  if (coords.length > 0) coords.push([coords[0][0], coords[0][1]])
  return { type: 'Polygon', coordinates: [coords] }
}

/** A short human description of a location's fence. */
export function fenceSummary(loc: Location): string {
  if (loc.fenceType === 'circle') {
    return loc.radiusM != null ? `Circle, ${loc.radiusM} m` : 'Circle'
  }
  const n = ringFromPolygon(loc.polygon).length
  return `Polygon, ${n} points`
}

/** True when the location has drawable fence geometry. */
export function hasFence(loc: Location): boolean {
  if (loc.fenceType === 'circle') {
    return loc.centreLat != null && loc.centreLng != null && loc.radiusM != null
  }
  return ringFromPolygon(loc.polygon).length >= 3
}
