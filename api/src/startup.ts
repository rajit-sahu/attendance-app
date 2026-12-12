import type { Db } from './db/db.js';
import { hashSecret } from './passwords.js';

/**
 * Make sure someone can sign in to the HR website. If there are no admin users
 * yet, create one from ADMIN_EMAIL / ADMIN_PASSWORD. Never touches existing admins.
 */
export async function ensureFirstAdmin(
  db: Db,
  email: string | undefined,
  password: string | undefined,
): Promise<'created' | 'exists' | 'missing'> {
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM admin_users`);
  if (rows[0].n > 0) return 'exists';
  if (!email || !password) return 'missing';
  if (password.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
  await db.query(`INSERT INTO admin_users (email, name, role, password_hash) VALUES ($1, 'HR Admin', 'hr_admin', $2)`, [
    email.trim().toLowerCase(),
    await hashSecret(password),
  ]);
  return 'created';
}
