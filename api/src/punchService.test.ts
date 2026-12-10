import { beforeEach, describe, expect, it } from 'vitest';
import { submitPunch } from './punchService.js';
import { MemoryStore, sampleData } from './testing/memoryStore.js';

const NOW = new Date('2026-12-10T04:02:00Z');
const at = (iso: string) => new Date(iso);
const inside = { lat: sampleData.headOffice.fence.centre.lat, lng: sampleData.headOffice.fence.centre.lng };

let store: MemoryStore;
beforeEach(() => {
  store = new MemoryStore(sampleData);
});

describe('submitPunch', () => {
  it('saves an accepted check-in with the server time, not the phone time', async () => {
    const d = await submitPunch(store, 'E001', {
      action: 'in', deviceId: 'dev-1', ...inside, accuracyM: 8, deviceTime: '2020-01-01T00:00:00Z',
    }, NOW);
    expect(d.result).toBe('accepted');
    expect(store.punches).toHaveLength(1);
    expect(store.punches[0]).toMatchObject({
      action: 'in', result: 'accepted', serverTimeUtc: NOW, deviceTime: at('2020-01-01T00:00:00Z'),
      matchedLocationId: 'loc-ho', isOffline: false,
    });
  });

  it('saves a refused attempt with its reason', async () => {
    await submitPunch(store, 'E001', { action: 'in', deviceId: 'dev-1', lat: 25.5, lng: 46.6, accuracyM: 8 }, NOW);
    expect(store.punches[0]).toMatchObject({ result: 'refused', refusalReason: 'outside_geofence' });
  });

  it('does not save a double tap', async () => {
    const req = { action: 'in' as const, deviceId: 'dev-1', ...inside, accuracyM: 8 };
    await submitPunch(store, 'E001', req, NOW);
    const second = await submitPunch(store, 'E001', req, new Date(NOW.getTime() + 30_000));
    expect(second.result).toBe('ignored');
    expect(store.punches).toHaveLength(1);
  });

  it('uses the previous accepted punch for sequence checks', async () => {
    const req = { action: 'in' as const, deviceId: 'dev-1', ...inside, accuracyM: 8 };
    await submitPunch(store, 'E001', req, NOW);
    const again = await submitPunch(store, 'E001', req, new Date(NOW.getTime() + 3_600_000));
    expect(again).toMatchObject({ result: 'refused', reason: 'already_checked_in' });
  });

  it('stores no location for an exempt employee even if the phone sent one', async () => {
    const d = await submitPunch(store, 'E003', { action: 'in', deviceId: 'dev-3', ...inside, accuracyM: 8 }, NOW);
    expect(d.isExempt).toBe(true);
    expect(store.punches[0]).toMatchObject({ isExempt: true, lat: null, lng: null, gpsAccuracyM: null });
  });

  it('marks an offline punch', async () => {
    await submitPunch(store, 'E001', { action: 'in', deviceId: 'dev-1', ...inside, accuracyM: 8, offline: true }, NOW);
    expect(store.punches[0].isOffline).toBe(true);
  });

  it('throws for an unknown employee', async () => {
    await expect(submitPunch(store, 'NOPE', { action: 'in', deviceId: 'x' }, NOW)).rejects.toThrow('employee_not_found');
  });
});
