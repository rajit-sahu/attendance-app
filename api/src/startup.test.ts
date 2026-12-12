import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { ensureFirstAdmin } from './startup.js';
import { ADMIN, createTestDb } from './testing/fixtures.js';

describe('ensureFirstAdmin', () => {
  it('creates the first HR admin from settings when there is none', async () => {
    const { db } = await createTestDb();
    await db.query('DELETE FROM admin_users');
    expect(await ensureFirstAdmin(db, 'first@example.com', 'first-admin-password')).toBe('created');
    const app = buildApp({ db, tokenSecret: 's' });
    const res = await app.inject({ method: 'POST', url: '/admin/login', payload: { email: 'first@example.com', password: 'first-admin-password' } });
    expect(res.statusCode).toBe(200);
  });

  it('does nothing when an admin already exists', async () => {
    const { db } = await createTestDb();
    expect(await ensureFirstAdmin(db, 'other@example.com', 'another-password')).toBe('exists');
    expect((await db.query('SELECT email FROM admin_users')).rows.map((r) => r.email)).toEqual([ADMIN.email]);
  });

  it('reports when there is no admin and no settings to create one', async () => {
    const { db } = await createTestDb();
    await db.query('DELETE FROM admin_users');
    expect(await ensureFirstAdmin(db, undefined, undefined)).toBe('missing');
  });

  it('refuses a first-admin password shorter than 10 characters', async () => {
    const { db } = await createTestDb();
    await db.query('DELETE FROM admin_users');
    await expect(ensureFirstAdmin(db, 'a@example.com', 'short')).rejects.toThrow(/10 characters/);
  });
});

describe('HR website hosting', () => {
  const portalDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'portal-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Aria Time HR</title>');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
    return dir;
  };

  it('serves the website at /portal/ and its files', async () => {
    const { db } = await createTestDb();
    const app = buildApp({ db, tokenSecret: 's', portalDir: portalDir() });
    expect((await app.inject({ url: '/portal/' })).body).toContain('Aria Time HR');
    expect((await app.inject({ url: '/portal/assets/app.js' })).body).toBe('console.log(1)');
  });

  it('serves index.html for the website\'s own page links', async () => {
    const { db } = await createTestDb();
    const app = buildApp({ db, tokenSecret: 's', portalDir: portalDir() });
    const res = await app.inject({ url: '/portal/employees' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Aria Time HR');
  });

  it('redirects / to the website', async () => {
    const { db } = await createTestDb();
    const app = buildApp({ db, tokenSecret: 's', portalDir: portalDir() });
    const res = await app.inject({ url: '/' });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/portal/');
  });

  it('still returns JSON 404 for unknown API paths', async () => {
    const { db } = await createTestDb();
    const app = buildApp({ db, tokenSecret: 's', portalDir: portalDir() });
    expect((await app.inject({ url: '/nope' })).statusCode).toBe(404);
  });
});
