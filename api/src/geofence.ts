// Geofence maths. Pure functions, no I/O, so the server's final say on a
// punch is easy to test. Fences are small (30 m to a few km), so polygon
// distances use a local flat projection around the point being checked.

export type Point = { lat: number; lng: number };

export type Fence =
  | { kind: 'circle'; centre: Point; radiusM: number }
  | { kind: 'polygon'; ring: Point[] };

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle (haversine) distance in metres. */
export function distanceMeters(a: Point, b: Point): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 0 when the point is inside the fence, otherwise metres to its nearest edge. */
export function distanceOutsideFence(p: Point, fence: Fence): number {
  if (fence.kind === 'circle') {
    return Math.max(0, distanceMeters(p, fence.centre) - fence.radiusM);
  }
  return distanceOutsidePolygon(p, fence.ring);
}

function distanceOutsidePolygon(p: Point, ring: Point[]): number {
  // Project to metres on a plane centred on p: p becomes (0, 0).
  const mPerDegLat = (Math.PI * EARTH_RADIUS_M) / 180;
  const mPerDegLng = mPerDegLat * Math.cos(toRad(p.lat));
  const pts = ring.map((q) => ({ x: (q.lng - p.lng) * mPerDegLng, y: (q.lat - p.lat) * mPerDegLat }));

  let inside = false;
  let nearest = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j];
    const b = pts[i];
    // Ray cast along +x from the origin.
    if (a.y > 0 !== b.y > 0 && 0 < a.x + ((0 - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
    nearest = Math.min(nearest, distanceToSegment(a, b));
  }
  return inside ? 0 : nearest;
}

/** Distance from the origin to segment ab. */
function distanceToSegment(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / lenSq));
  return Math.hypot(a.x + t * dx, a.y + t * dy);
}

export type FenceMatch =
  | { matchedId: string }
  | { matchedId: null; nearestId: string | null; distanceM: number | null };

/** Which allowed location contains the point, or which is nearest and how far outside. */
export function matchFence(p: Point, locations: { id: string; fence: Fence }[]): FenceMatch {
  let nearestId: string | null = null;
  let nearestDist = Infinity;
  for (const loc of locations) {
    const d = distanceOutsideFence(p, loc.fence);
    if (d === 0) return { matchedId: loc.id };
    if (d < nearestDist) {
      nearestDist = d;
      nearestId = loc.id;
    }
  }
  return { matchedId: null, nearestId, distanceM: nearestId === null ? null : nearestDist };
}
