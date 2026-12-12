import type { Location } from '../api'
import { orderedLocations } from '../filters'

/** <option>s for every location, sites indented under their parent. */
export function LocationOptions({ locations, exclude }: { locations: Location[]; exclude?: (l: Location) => boolean }) {
  return (
    <>
      {orderedLocations(locations)
        .filter(({ loc }) => !exclude?.(loc))
        .map(({ loc, depth }) => (
          <option key={loc.id} value={loc.id}>
            {depth > 0 ? '   — ' : ''}
            {loc.name} ({loc.code}){loc.isActive ? '' : ' [inactive]'}
          </option>
        ))}
    </>
  )
}
