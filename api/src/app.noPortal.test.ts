// When the server doesn't host the HR website (on Vercel the website is served as static files),
// it must not load @fastify/static: Vercel's module loader can't run that package's ESM-only
// dependency (content-disposition 3), which crashed every request there.
import { describe, expect, it, vi } from 'vitest';
import { createTestDb } from './testing/fixtures.js';

vi.mock('@fastify/static', () => {
  throw new Error('@fastify/static was loaded although no website folder was given');
});

describe('API without the HR website', () => {
  it('starts and answers requests without loading @fastify/static', async () => {
    const { buildApp } = await import('./app.js');
    const { db } = await createTestDb();
    const app = buildApp({ db, tokenSecret: 's' });
    const res = await app.inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});
