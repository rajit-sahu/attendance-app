// Sample data for local testing: two locations and five employees (E001-E005).
// Change the coordinates to a place you can stand in to test check-in for real.
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadEnv } from '../env.js';

export async function seed(pool: pg.Pool) {
  await pool.query(`
    INSERT INTO locations (code, name, type, country, city, timezone, fence_type, centre_lat, centre_lng, radius_m, offsite_checkout_rule)
    VALUES ('HO-RUH', 'Head Office', 'office',  'SA', 'Riyadh', 'Asia/Riyadh', 'circle', 24.7136, 46.6753, 150, 'block'),
           ('F1-RUH', 'Factory 1',   'factory', 'SA', 'Riyadh', 'Asia/Riyadh', 'circle', 24.7586, 46.6753, 400, 'flag')
    ON CONFLICT (code) DO NOTHING`);
  await pool.query(`
    INSERT INTO employees (employee_code, name, timezone, attendance_mode, status, registered_device_id, primary_location_id)
    SELECT v.code, v.name, 'Asia/Riyadh', v.mode, v.status, v.device, (SELECT id FROM locations WHERE code = 'HO-RUH')
      FROM (VALUES ('E001','On-site Olivia','onsite','active',NULL),
                   ('E002','Multi-site Mo','multisite','active',NULL),
                   ('E003','Exempt Erin','exempt','active',NULL),
                   ('E004','Exited Ed','onsite','exited',NULL),
                   ('E005','New-phone Nia','onsite','active',NULL)) AS v(code, name, mode, status, device)
    ON CONFLICT (employee_code) DO NOTHING`);
  await pool.query(`
    INSERT INTO employee_locations (employee_id, location_id)
    SELECT e.id, l.id FROM employees e, locations l WHERE e.employee_code = 'E002' AND l.code = 'F1-RUH'
    ON CONFLICT DO NOTHING`);
  await pool.query(`
    INSERT INTO exemptions (employee_id, reason, start_date, approved_by)
    SELECT id, 'remote_work', DATE '2026-01-01', 'seed' FROM employees
     WHERE employee_code = 'E003' AND NOT EXISTS (SELECT 1 FROM exemptions x WHERE x.employee_id = employees.id)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pool = new pg.Pool({ connectionString: loadEnv().databaseUrl });
  seed(pool)
    .then(() => console.log('seeded sample data'))
    .finally(() => pool.end());
}
