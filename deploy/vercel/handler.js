// Vercel Function that runs the Aria Time API (the same Fastify app as the Docker image).
// vercel.json sends every request that isn't an HR website file here.
// On a cold start it applies database migrations and creates the first HR admin, like server.ts.
import { buildApp } from '../server/app.js';
import { pgDb } from '../server/db/db.js';
import { migrate } from '../server/db/migrate.js';
import { loadEnv } from '../server/env.js';
import { ensureFirstAdmin } from '../server/startup.js';

let ready;

async function start() {
  const env = loadEnv();
  const db = pgDb(env.databaseUrl, { ssl: env.databaseSsl });
  const app = buildApp({ db, tokenSecret: env.tokenSecret, logger: true });
  await migrate(db, (m) => app.log.info(m));
  const admin = await ensureFirstAdmin(db, env.adminEmail, env.adminPassword);
  if (admin === 'created') app.log.info(`Created first HR admin ${env.adminEmail}`);
  if (admin === 'missing') app.log.warn('No HR admin exists. Set ADMIN_EMAIL and ADMIN_PASSWORD and redeploy.');
  await app.ready();
  return app;
}

export default async function handler(req, res) {
  if (!ready) {
    ready = start().catch((err) => {
      ready = undefined; // try again on the next request
      throw err;
    });
  }
  const app = await ready;
  app.server.emit('request', req, res);
}
