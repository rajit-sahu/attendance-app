// Leaflet maps with OpenStreetMap tiles (no API key).
import 'leaflet/dist/leaflet.css'
import { icon, latLng, latLngBounds, type LatLngBounds, type Marker as LeafletMarker, type PathOptions } from 'leaflet'
import iconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png'
import iconUrl from 'leaflet/dist/images/marker-icon.png'
import shadowUrl from 'leaflet/dist/images/marker-shadow.png'
import { useEffect, type ReactNode } from 'react'
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import { Link } from 'react-router'
import type { FenceType, Location } from '../api'
import { fenceSummary, hasFence, ringFromPolygon, round6, type LatLng } from '../geo'
import { LOCATION_TYPE_LABELS } from '../format'

const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

// Used only when there is nothing to show yet.
const DEFAULT_CENTER: [number, number] = [24.7136, 46.6753]
const DEFAULT_ZOOM = 5

// Bundlers break Leaflet's default marker image paths, so give the marker its icon explicitly.
const markerIcon = icon({
  iconUrl,
  iconRetinaUrl,
  shadowUrl,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  tooltipAnchor: [16, -28],
  shadowSize: [41, 41],
})

// Geofences are drawn in ARIA Red (the Red Circle); sites under a parent location in black.
const STYLE_ACTIVE: PathOptions = { color: '#c00000', weight: 2, fillOpacity: 0.15 }
const STYLE_SITE: PathOptions = { color: '#000000', weight: 2, fillOpacity: 0.12 }
const STYLE_INACTIVE: PathOptions = { color: '#7a808a', weight: 2, dashArray: '6 6', fillOpacity: 0.05 }
const STYLE_EDITING: PathOptions = { color: '#c00000', weight: 3, fillOpacity: 0.2 }

function fenceStyle(loc: Location): PathOptions {
  if (!loc.isActive) return STYLE_INACTIVE
  return loc.parentLocationId ? STYLE_SITE : STYLE_ACTIVE
}

function OsmTiles() {
  return <TileLayer url={OSM_URL} attribution={OSM_ATTRIBUTION} maxZoom={19} />
}

function locationBounds(loc: Location): LatLngBounds | null {
  if (loc.fenceType === 'circle') {
    if (loc.centreLat == null || loc.centreLng == null) return null
    return latLng(loc.centreLat, loc.centreLng).toBounds((loc.radiusM ?? 100) * 2)
  }
  const ring = ringFromPolygon(loc.polygon)
  return ring.length ? latLngBounds(ring.map((p) => [p.lat, p.lng] as [number, number])) : null
}

function boundsOf(locs: Location[]): LatLngBounds | null {
  let all: LatLngBounds | null = null
  for (const loc of locs) {
    const b = locationBounds(loc)
    if (!b) continue
    all = all ? all.extend(b) : b
  }
  return all
}

/** Fit the map to `bounds` when they change (compared by value, not object identity). */
function FitBounds({ bounds }: { bounds: LatLngBounds | null }) {
  const map = useMap()
  const bbox = bounds && bounds.isValid() ? bounds.toBBoxString() : ''
  useEffect(() => {
    if (!bbox) return
    const [west, south, east, north] = bbox.split(',').map(Number)
    map.fitBounds(
      [
        [south, west],
        [north, east],
      ],
      { padding: [24, 24], maxZoom: 17 },
    )
  }, [map, bbox])
  return null
}

function FenceShape({
  loc,
  style,
  interactive = true,
  children,
}: {
  loc: Location
  style: PathOptions
  interactive?: boolean
  children?: ReactNode
}) {
  if (loc.fenceType === 'circle' && loc.centreLat != null && loc.centreLng != null && loc.radiusM != null) {
    return (
      <Circle center={[loc.centreLat, loc.centreLng]} radius={loc.radiusM} pathOptions={style} interactive={interactive}>
        {children}
      </Circle>
    )
  }
  const ring = ringFromPolygon(loc.polygon)
  if (ring.length < 3) return null
  return (
    <Polygon positions={ring.map((p) => [p.lat, p.lng] as [number, number])} pathOptions={style} interactive={interactive}>
      {children}
    </Polygon>
  )
}

export function MapLegend() {
  return (
    <ul className="map-legend" aria-label="Map legend">
      <li>
        <span className="swatch swatch-active" aria-hidden="true" /> Location
      </li>
      <li>
        <span className="swatch swatch-site" aria-hidden="true" /> Site (has a parent location)
      </li>
      <li>
        <span className="swatch swatch-inactive" aria-hidden="true" /> Inactive
      </li>
    </ul>
  )
}

/** Every geofence on one map, so overlaps and gaps are easy to spot. */
export function AllFencesMap({ locations, locationNames }: { locations: Location[]; locationNames: Map<string, string> }) {
  const drawable = locations.filter(hasFence)
  const bounds = boundsOf(drawable)

  return (
    <div className="map-block">
      <MapContainer center={DEFAULT_CENTER} zoom={DEFAULT_ZOOM} className="map" scrollWheelZoom={false}>
        <OsmTiles />
        <FitBounds bounds={bounds} />
        {drawable.map((loc) => (
          <FenceShape key={loc.id} loc={loc} style={fenceStyle(loc)}>
            <Tooltip sticky>
              {loc.name} ({loc.code})
            </Tooltip>
            <Popup>
              <strong>{loc.name}</strong> ({loc.code})
              <br />
              {LOCATION_TYPE_LABELS[loc.type]}
              {loc.parentLocationId && <> · site of {locationNames.get(loc.parentLocationId) ?? 'unknown'}</>}
              <br />
              {fenceSummary(loc)} · {loc.isActive ? 'Active' : 'Inactive'}
              <br />
              <Link to={`/locations/${loc.id}`}>Edit location</Link>
            </Popup>
          </FenceShape>
        ))}
      </MapContainer>
      <MapLegend />
      {drawable.length < locations.length && (
        <p className="muted small">{locations.length - drawable.length} location(s) have no complete fence and are not shown.</p>
      )}
    </div>
  )
}

function ClickHandler({ onClick }: { onClick: (p: LatLng) => void }) {
  useMapEvents({
    click(e) {
      onClick({ lat: round6(e.latlng.lat), lng: round6(e.latlng.lng) })
    },
  })
  return null
}

export interface FocusRequest {
  centre: LatLng
  radiusM: number | null
  seq: number
}

/** Move the map to a point typed or pasted into the form. */
function FocusOn({ focus }: { focus: FocusRequest | null }) {
  const map = useMap()
  const seq = focus?.seq ?? 0
  const lat = focus?.centre.lat
  const lng = focus?.centre.lng
  const radius = focus?.radiusM && focus.radiusM > 0 ? focus.radiusM : 200
  useEffect(() => {
    // seq is a dependency so that re-requesting the same point moves the map back to it.
    if (!seq || lat === undefined || lng === undefined) return
    map.fitBounds(latLng(lat, lng).toBounds(radius * 2.6), { maxZoom: 17 })
  }, [map, seq, lat, lng, radius])
  return null
}

/**
 * Map for drawing one location's fence. Circle: click to drop the centre pin (or drag it);
 * the radius comes from the form. Polygon: each click adds a point.
 * Other locations are drawn for context so overlaps are visible.
 */
export function FenceEditorMap({
  fenceType,
  centre,
  radiusM,
  ring,
  onMapClick,
  onCentreDrag,
  others,
  focus,
  initialLocation,
}: {
  fenceType: FenceType
  centre: LatLng | null
  radiusM: number | null
  ring: LatLng[]
  onMapClick: (p: LatLng) => void
  onCentreDrag: (p: LatLng) => void
  others: Location[]
  focus: FocusRequest | null
  /** The saved location being edited (null when adding), used to frame the map at first. */
  initialLocation: Location | null
}) {
  const drawableOthers = others.filter(hasFence)
  const initialBounds =
    (initialLocation && hasFence(initialLocation) ? locationBounds(initialLocation) : null) ?? boundsOf(drawableOthers)
  const ringPositions = ring.map((p) => [p.lat, p.lng] as [number, number])

  return (
    // No scroll-wheel zoom (scrolling the form would zoom the map) and no double-click zoom
    // (each click drops the pin or adds a polygon point). Zoom with the +/− buttons or pinch.
    <MapContainer
      center={DEFAULT_CENTER}
      zoom={DEFAULT_ZOOM}
      className="map map-editing"
      scrollWheelZoom={false}
      doubleClickZoom={false}
    >
      <OsmTiles />
      <FitBounds bounds={initialBounds} />
      <FocusOn focus={focus} />
      <ClickHandler onClick={onMapClick} />

      {drawableOthers.map((loc) => (
        <FenceShape key={loc.id} loc={loc} style={fenceStyle(loc)}>
          <Tooltip sticky>
            {loc.name} ({loc.code})
          </Tooltip>
        </FenceShape>
      ))}

      {fenceType === 'circle' && centre && (
        <>
          {radiusM != null && radiusM > 0 && (
            <Circle center={[centre.lat, centre.lng]} radius={radiusM} pathOptions={STYLE_EDITING} interactive={false} />
          )}
          <Marker
            position={[centre.lat, centre.lng]}
            icon={markerIcon}
            draggable
            title="Fence centre. Drag to move, or click elsewhere on the map."
            alt="Fence centre"
            eventHandlers={{
              dragend(e) {
                const p = (e.target as LeafletMarker).getLatLng()
                onCentreDrag({ lat: round6(p.lat), lng: round6(p.lng) })
              },
            }}
          />
        </>
      )}

      {fenceType === 'polygon' && (
        <>
          {ring.length >= 3 && <Polygon positions={ringPositions} pathOptions={STYLE_EDITING} interactive={false} />}
          {ring.length === 2 && <Polyline positions={ringPositions} pathOptions={STYLE_EDITING} interactive={false} />}
          {ring.map((p, i) => (
            <CircleMarker
              key={`${i}-${p.lat}-${p.lng}`}
              center={[p.lat, p.lng]}
              radius={i === 0 ? 6 : 4}
              interactive={false}
              pathOptions={{ color: '#c00000', weight: 2, fillColor: i === 0 ? '#c00000' : '#ffffff', fillOpacity: 1 }}
            />
          ))}
        </>
      )}
    </MapContainer>
  )
}
