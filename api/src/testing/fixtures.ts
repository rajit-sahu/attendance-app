// Test database: PGlite (real PostgreSQL in WebAssembly, in-process) with the
// real migrations and a small known data set. Not used in production.

import { PGlite } from '@electric-sql/pglite';
import type { Db } from '../db/db.js';
import { migrate } from '../db/migrate.js';
import { PgStore } from '../db/pgStore.js';
import { hashSecret } from '../passwords.js';

export const ids = {
  headOffice: '00000000-0000-4000-8000-0000000000a1',
  factory: '00000000-0000-4000-8000-0000000000a2',
};
export const HO_CENTRE = { lat: 24.7136, lng: 46.6753 };
export const F1_CENTRE = { lat: 24.7586, lng: 46.6753 }; // ~5 km north
export const TEST_PIN = '1234';
export const ADMIN = { email: 'hr@example.com', password: 'correct-horse-battery' };

export function pgliteDb(pg: PGlite): Db {
  return {
    query: (text, params) => pg.query(text, params as any[]) as any,
    transaction: (fn) => pg.transaction((tx) => fn({ query: (text, params) => tx.query(text, params as any[]) as any })),
    close: () => pg.close(),
  };
}

/** A fresh migrated database with sample locations, employees E001–E005 and one HR admin. */
export async function createTestDb() {
  const db = pgliteDb(new PGlite());
  await migrate(db);
  const pin = await hashSecret(TEST_PIN);

  await db.query(
    `INSERT INTO locations (id, code, name, type, country, timezone, fence_type, centre_lat, centre_lng, radius_m, offsite_checkout_rule)
     VALUES ($1, 'HO', 'Head Office', 'office', 'SA', 'Asia/Riyadh', 'circle', $3, $4, 150, 'block'),
            ($2, 'F1', 'Factory 1', 'factory', 'SA', 'Asia/Riyadh', 'circle', $5, $6, 400, 'flag')`,
    [ids.headOffice, ids.factory, HO_CENTRE.lat, HO_CENTRE.lng, F1_CENTRE.lat, F1_CENTRE.lng],
  );
  const employees: [string, string, string, string, string | null, string | null][] = [
    ['E001', 'On-site Olivia', 'onsite', 'active', 'dev-1', 'Operations'],
    ['E002', 'Multi-site Mo', 'multisite', 'active', 'dev-2', 'Engineering'],
    ['E003', 'Exempt Erin', 'exempt', 'active', 'dev-3', 'Sales'],
    ['E004', 'Exited Ed', 'onsite', 'exited', 'dev-4', 'Operations'],
    ['E005', 'New-phone Nia', 'onsite', 'active', null, 'Operations'],
  ];
  for (const [code, name, mode, status, device, dept] of employees) {
    await db.query(
      `INSERT INTO employees (employee_code, name, timezone, attendance_mode, status, registered_device_id,
                              department, primary_location_id, login_pin_hash)
       VALUES ($1, $2, 'Asia/Riyadh', $3, $4, $5, $6, $7, $8)`,
      [code, name, mode, status, device, dept, ids.headOffice, pin],
    );
  }
  await db.query(
    `INSERT INTO employee_locations (employee_id, location_id)
     SELECT id, $1 FROM employees WHERE employee_code = 'E002'`,
    [ids.factory],
  );
  await db.query(
    `INSERT INTO exemptions (employee_id, reason, start_date, approved_by)
     SELECT id, 'remote_work', DATE '2026-01-01', 'seed' FROM employees WHERE employee_code = 'E003'`,
  );
  await db.query(
    `INSERT INTO admin_users (email, name, password_hash) VALUES ($1, 'HR Admin', $2)`,
    [ADMIN.email, await hashSecret(ADMIN.password)],
  );

  return { db, store: new PgStore(db) };
}

export async function employeeId(db: Db, code: string): Promise<string> {
  return (await db.query('SELECT id::text FROM employees WHERE employee_code = $1', [code])).rows[0].id;
}
