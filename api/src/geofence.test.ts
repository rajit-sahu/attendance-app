import { describe, expect, it } from 'vitest';
import { distanceMeters, distanceOutsideFence, matchFence, type Fence } from './geofence.js';

// Riyadh-ish reference point. 1e-5 deg latitude is about 1.11 m.
const HO = { lat: 24.7136, lng: 46.6753 };
const metresNorth = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 111_195, lng: p.lng });
const metresEast = (p: { lat: number; lng: number }, m: number) => ({
  lat: p.lat,
  lng: p.lng + m / (111_195 * Math.cos((p.lat * Math.PI) / 180)),
});

describe('distanceMeters', () => {
  it('measures one degree of latitude as about 111.2 km', () => {
    expect(distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195, -1);
  });

  it('is zero for the same point', () => {
    expect(distanceMeters(HO, HO)).toBe(0);
  });
});

describe('distanceOutsideFence: circle', () => {
  const fence: Fence = { kind: 'circle', centre: HO, radiusM: 150 };

  it('is 0 for a point inside the radius', () => {
    expect(distanceOutsideFence(metresNorth(HO, 100), fence)).toBe(0);
  });

  it('is the distance past the edge for a point outside', () => {
    expect(distanceOutsideFence(metresNorth(HO, 200), fence)).toBeCloseTo(50, 0);
  });
});

describe('distanceOutsideFence: polygon', () => {
  // 200 m x 200 m square with HO at its south-west corner.
  const ring = [HO, metresEast(HO, 200), metresNorth(metresEast(HO, 200), 200), metresNorth(HO, 200)];
  const fence: Fence = { kind: 'polygon', ring };
  const centre = metresNorth(metresEast(HO, 100), 100);

  it('is 0 for a point inside the polygon', () => {
    expect(distanceOutsideFence(centre, fence)).toBe(0);
  });

  it('is the distance to the nearest edge for a point outside', () => {
    expect(distanceOutsideFence(metresEast(centre, 160), fence)).toBeCloseTo(60, 0);
  });

  it('handles a concave (L-shaped) polygon', () => {
    // L shape: the north-east 100x100 quarter of the square is cut out.
    const l = [
      HO,
      metresEast(HO, 200),
      metresNorth(metresEast(HO, 200), 100),
      metresNorth(metresEast(HO, 100), 100),
      metresNorth(metresEast(HO, 100), 200),
      metresNorth(HO, 200),
    ];
    const inNotch = metresNorth(metresEast(HO, 150), 150);
    expect(distanceOutsideFence(inNotch, { kind: 'polygon', ring: l })).toBeCloseTo(50, 0);
  });
});

describe('matchFence', () => {
  const head = { id: 'HO', fence: { kind: 'circle', centre: HO, radiusM: 150 } as Fence };
  const factory = {
    id: 'F1',
    fence: { kind: 'circle', centre: metresEast(HO, 5_000), radiusM: 400 } as Fence,
  };

  it('returns the location whose fence contains the point', () => {
    const r = matchFence(metresEast(HO, 5_100), [head, factory]);
    expect(r).toEqual({ matchedId: 'F1' });
  });

  it('returns the nearest location and how far outside it the point is', () => {
    const r = matchFence(metresNorth(HO, 1_550), [head, factory]);
    expect(r.matchedId).toBeNull();
    if (r.matchedId === null) {
      expect(r.nearestId).toBe('HO');
      expect(r.distanceM).toBeCloseTo(1_400, 0);
    }
  });

  it('returns no nearest location when the employee has none assigned', () => {
    expect(matchFence(HO, [])).toEqual({ matchedId: null, nearestId: null, distanceM: null });
  });
});
