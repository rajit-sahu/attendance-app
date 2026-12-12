// Report filters, kept in the page URL so a filtered view can be bookmarked or shared.
import type { Location, PunchFilters, PunchResult } from './api'
import { todayIso } from './format'

export interface FilterValues {
  from: string
  to: string
  employeeCode: string
  department: string
  locationId: string
  result: '' | PunchResult
}

export function readFilters(params: URLSearchParams): FilterValues {
  const today = todayIso()
  const result = params.get('result')
  return {
    from: params.get('from') || today,
    to: params.get('to') || today,
    employeeCode: params.get('employeeCode') ?? '',
    department: params.get('department') ?? '',
    locationId: params.get('locationId') ?? '',
    result: result === 'accepted' || result === 'refused' ? result : '',
  }
}

/** Only non-empty values, trimmed. */
export function toQuery(f: FilterValues, includeResult: boolean): PunchFilters {
  const q: PunchFilters = {}
  if (f.from) q.from = f.from
  if (f.to) q.to = f.to
  if (f.employeeCode.trim()) q.employeeCode = f.employeeCode.trim()
  if (f.department.trim()) q.department = f.department.trim()
  if (f.locationId) q.locationId = f.locationId
  if (includeResult && f.result) q.result = f.result
  return q
}

export function toSearchParams(f: FilterValues, includeResult: boolean): URLSearchParams {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(toQuery(f, includeResult))) p.set(k, String(v))
  return p
}

/** Locations in hierarchy order: each top-level location followed by its sites. */
export function orderedLocations(locs: Location[]): { loc: Location; depth: number }[] {
  const byName = [...locs].sort((a, b) => a.name.localeCompare(b.name))
  const ids = new Set(locs.map((l) => l.id))
  const out: { loc: Location; depth: number }[] = []
  const placed = new Set<string>()
  for (const top of byName) {
    if (top.parentLocationId && ids.has(top.parentLocationId)) continue
    out.push({ loc: top, depth: 0 })
    placed.add(top.id)
    for (const site of byName) {
      if (site.parentLocationId === top.id) {
        out.push({ loc: site, depth: 1 })
        placed.add(site.id)
      }
    }
  }
  // Deeper levels (not expected in a two-level hierarchy) go last rather than disappearing.
  for (const l of byName) if (!placed.has(l.id)) out.push({ loc: l, depth: 1 })
  return out
}
