// Integration tests against a real PostgreSQL. Skipped unless DATABASE_URL is
// set (e.g. `npm run db:up`, then copy .env.example to .env).
import { existsSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { submitPunch } from '../punchService.js';
import { migrate } from './migrate.js';
import { PgStore } from './pgStore.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;

describe.skipIf(!url)('PgStore (needs DATABASE_URL)', () => {
  let pool: pg.Pool;
  let store: PgStore;
  const run = Date.now().toString(36); // unique codes so reruns don't collide
  const NOW = new Date('2026-12-10T04:02:00Z');

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    await migrate(pool);
    store = new PgStore(pool);
    const loc = await pool.query(
      `INSERT INTO locations (code, name, type, country, timezone, fence_type, polygon)
       VALUES ($1, 'Test Yard', 'factory', 'SA', 'Asia/Riyadh', 'polygon', $2) RETURNING id`,
      [`T-${run}`, { type: 'Polygon', coordinates: [[[46.0, 24.0], [46.01, 24.0], [46.01, 24.01], [46.0, 24.01], [46.0, 24.0]]] }],
    );
    await pool.query(
      `INSERT INTO employees (employee_code, name, timezone, primary_location_id, registered_device_id)
       VALUES ($1, 'Test Person', 'Asia/Riyadh', $2, 'dev-t')`,
      [`T-${run}`, loc.rows[0].id],
    );
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('loads the employee with a polygon fence', async () => {
    const e = await store.findEmployeeByCode(`T-${run}`);
    expect(e?.allowedLocations[0].fence).toMatchObject({ kind: 'polygon' });
  });

  it('records an accepted punch and returns it as the last accepted', async () => {
    const d = await submitPunch(store, `T-${run}`, { action: 'in', deviceId: 'dev-t', lat: 24.005, lng: 46.005, accuracyM: 5 }, NOW);
    expect(d.result).toBe('accepted');
    const e = (await store.findEmployeeByCode(`T-${run}`))!;
    expect(await store.lastAcceptedPunch(e.id)).toMatchObject({ action: 'in', serverTime: NOW });
  });

  it('lets only one of two simultaneous check-outs through', async () => {
    const later = new Date(NOW.getTime() + 3_600_000);
    const req = { action: 'out' as const, deviceId: 'dev-t', lat: 24.005, lng: 46.005, accuracyM: 5 };
    const results = await Promise.all([submitPunch(store, `T-${run}`, req, later), submitPunch(store, `T-${run}`, req, later)]);
    expect(results.map((r) => r.result).sort()).toEqual(['accepted', 'ignored']);
  });

  it('never updates or deletes punches', async () => {
    const e = (await store.findEmployeeByCode(`T-${run}`))!;
    await pool.query('DELETE FROM punches WHERE employee_id = $1', [e.id]);
    await pool.query("UPDATE punches SET result = 'refused' WHERE employee_id = $1", [e.id]);
    const rows = await store.listPunches(e.id, new Date(0), new Date('2100-01-01'));
    expect(rows.filter((r) => r.result === 'accepted')).toHaveLength(2);
  });
});
