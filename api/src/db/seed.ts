// OPTIONAL demo data for trying the system out: two locations in Riyadh and
// five employees (E001-E005), all with PIN 1234. Do not run on the live system.
// Change the coordinates to a place you can stand in to test check-in for real.
import { fileURLToPath } from 'node:url';
import { pgDb, type Db } from './db.js';
import { loadEnv } from '../env.js';
import { hashSecret } from '../passwords.js';

export async function seedDemo(db: Db) {
  const pin = await hashSecret('1234');
  await db.query(`
    INSERT INTO locations (code, name, type, country, city, timezone, fence_type, centre_lat, centre_lng, radius_m, offsite_checkout_rule)
    VALUES ('HO-RUH', 'Head Office', 'office',  'SA', 'Riyadh', 'Asia/Riyadh', 'circle', 24.7136, 46.6753, 150, 'block'),
           ('F1-RUH', 'Factory 1',   'factory', 'SA', 'Riyadh', 'Asia/Riyadh', 'circle', 24.7586, 46.6753, 400, 'flag')
    ON CONFLICT (code) DO NOTHING`);
  await db.query(
    `INSERT INTO employees (employee_code, name, department, timezone, attendance_mode, status, primary_location_id, login_pin_hash)
     SELECT v.code, v.name, v.dept, 'Asia/Riyadh', v.mode, v.status, (SELECT id FROM locations WHERE code = 'HO-RUH'), $1
       FROM (VALUES ('E001','On-site Olivia','Operations','onsite','active'),
                    ('E002','Multi-site Mo','Engineering','multisite','active'),
                    ('E003','Exempt Erin','Sales','exempt','active'),
                    ('E004','Exited Ed','Operations','onsite','exited'),
                    ('E005','New-phone Nia','Operations','onsite','active')) AS v(code, name, dept, mode, status)
     ON CONFLICT (employee_code) DO NOTHING`,
    [pin],
  );
  await db.query(`
    INSERT INTO employee_locations (employee_id, location_id)
    SELECT e.id, l.id FROM employees e, locations l WHERE e.employee_code = 'E002' AND l.code = 'F1-RUH'
    ON CONFLICT DO NOTHING`);
  await db.query(`
    INSERT INTO exemptions (employee_id, reason, start_date, approved_by)
    SELECT id, 'remote_work', DATE '2026-01-01', 'demo' FROM employees
     WHERE employee_code = 'E003' AND NOT EXISTS (SELECT 1 FROM exemptions x WHERE x.employee_id = employees.id)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const env = loadEnv();
  const db = pgDb(env.databaseUrl, { ssl: env.databaseSsl });
  seedDemo(db)
    .then(() => console.log('demo data added (employees E001-E005, PIN 1234)'))
    .finally(() => db.close());
}
