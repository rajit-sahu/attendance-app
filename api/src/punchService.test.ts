import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from './db/db.js';
import type { PgStore } from './db/pgStore.js';
import { submitPunch } from './punchService.js';
import { createTestDb, HO_CENTRE, ids } from './testing/fixtures.js';

const NOW = new Date('2026-12-10T04:02:00Z');
const inside = { lat: HO_CENTRE.lat, lng: HO_CENTRE.lng };
const HOUR = 3_600_000;

let db: Db;
let store: PgStore;
beforeEach(async () => {
  ({ db, store } = await createTestDb());
});

const punches = async () =>
  (await db.query(`SELECT p.*, matched_location_id::text AS loc FROM punches p ORDER BY server_time_utc, id`)).rows;

describe('submitPunch', () => {
  it('saves an accepted check-in with the server time, not the phone time', async () => {
    const d = await submitPunch(store, 'E001', {
      action: 'in', deviceId: 'dev-1', ...inside, accuracyM: 8, deviceTime: '2020-01-01T00:00:00Z',
    }, NOW);
    expect(d.result).toBe('accepted');
    const rows = await punches();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'in', result: 'accepted', loc: ids.headOffice, is_offline: false });
    expect(new Date(rows[0].server_time_utc)).toEqual(NOW);
    expect(new Date(rows[0].device_time)).toEqual(new Date('2020-01-01T00:00:00Z'));
  });

  it('saves a refused attempt with its reason', async () => {
    await submitPunch(store, 'E001', { action: 'in', deviceId: 'dev-1', lat: 25.5, lng: 46.6, accuracyM: 8 }, NOW);
    expect((await punches())[0]).toMatchObject({ result: 'refused', refusal_reason: 'outside_geofence' });
  });

  it('does not save a double tap', async () => {
    const req = { action: 'in' as const, deviceId: 'dev-1', ...inside, accuracyM: 8 };
    await submitPunch(store, 'E001', req, NOW);
    const second = await submitPunch(store, 'E001', req, new Date(NOW.getTime() + 30_000));
    expect(second.result).toBe('ignored');
    expect(await punches()).toHaveLength(1);
  });

  it('uses the previous accepted punch for sequence checks', async () => {
    const req = { action: 'in' as const, deviceId: 'dev-1', ...inside, accuracyM: 8 };
    await submitPunch(store, 'E001', req, NOW);
    const again = await submitPunch(store, 'E001', req, new Date(NOW.getTime() + HOUR));
    expect(again).toMatchObject({ result: 'refused', reason: 'already_checked_in' });
  });

  it('stores no location for an exempt employee even if the phone sent one', async () => {
    const d = await submitPunch(store, 'E003', { action: 'in', deviceId: 'dev-3', ...inside, accuracyM: 8 }, NOW);
    expect(d.isExempt).toBe(true);
    expect((await punches())[0]).toMatchObject({ is_exempt: true, lat: null, lng: null, gps_accuracy_m: null });
  });

  it('accepts at a polygon-fenced location', async () => {
    const ring = [[46.0, 24.0], [46.01, 24.0], [46.01, 24.01], [46.0, 24.01], [46.0, 24.0]];
    await db.query(`UPDATE locations SET fence_type = 'polygon', polygon = $1::jsonb WHERE id = $2`, [
      JSON.stringify({ type: 'Polygon', coordinates: [ring] }), ids.headOffice,
    ]);
    const d = await submitPunch(store, 'E001', { action: 'in', deviceId: 'dev-1', lat: 24.005, lng: 46.005, accuracyM: 5 }, NOW);
    expect(d).toMatchObject({ result: 'accepted', matchedLocationId: ids.headOffice });
  });

  it('never updates or deletes punches', async () => {
    await submitPunch(store, 'E001', { action: 'in', deviceId: 'dev-1', ...inside, accuracyM: 8 }, NOW);
    await db.query('DELETE FROM punches');
    await db.query("UPDATE punches SET result = 'refused'");
    expect((await punches()).map((p) => p.result)).toEqual(['accepted']);
  });

  it('throws for an unknown employee', async () => {
    await expect(submitPunch(store, 'NOPE', { action: 'in', deviceId: 'x' }, NOW)).rejects.toThrow('employee_not_found');
  });
});

describe('submitPunch for a punch saved offline', () => {
  it('records it at the time it was made and marks it offline', async () => {
    const d = await submitPunch(store, 'E001', { action: 'in', deviceId: 'dev-1', ...inside, accuracyM: 8 }, NOW, {
      capturedAgoMs: 2 * HOUR,
    });
    expect(d.result).toBe('accepted');
    const [row] = await punches();
    expect(new Date(row.server_time_utc)).toEqual(new Date(NOW.getTime() - 2 * HOUR));
    expect(row).toMatchObject({ is_offline: true, needs_review: false });
  });

  it('flags punches held longer than 24 hours for HR review', async () => {
    await submitPunch(store, 'E001', { action: 'in', deviceId: 'dev-1', ...inside, accuracyM: 8 }, NOW, {
      capturedAgoMs: 25 * HOUR,
    });
    expect((await punches())[0]).toMatchObject({ is_offline: true, needs_review: true });
  });
});
