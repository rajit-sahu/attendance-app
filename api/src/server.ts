// Entry point: apply database migrations, make sure an HR admin exists, start HTTP.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildApp } from './app.js';
import { pgDb } from './db/db.js';
import { migrate } from './db/migrate.js';
import { loadEnv } from './env.js';
import { ensureFirstAdmin } from './startup.js';

const env = loadEnv();
const db = pgDb(env.databaseUrl, { ssl: env.databaseSsl });

const portalDir = env.portalDir ? resolve(env.portalDir) : undefined;
const app = buildApp({
  db,
  tokenSecret: env.tokenSecret,
  logger: true,
  portalDir: portalDir && existsSync(portalDir) ? portalDir : undefined,
});

async function main() {
  await migrate(db, (m) => app.log.info(m));
  const admin = await ensureFirstAdmin(db, env.adminEmail, env.adminPassword);
  if (admin === 'created') app.log.info(`Created first HR admin ${env.adminEmail}`);
  if (admin === 'missing') app.log.warn('No HR admin exists. Set ADMIN_EMAIL and ADMIN_PASSWORD and restart to create one.');
  if (portalDir && !existsSync(portalDir)) app.log.warn(`PORTAL_DIR ${portalDir} not found; HR website not served.`);

  // 0.0.0.0 so phones on the same network (and container port mapping) can reach it.
  await app.listen({ host: '0.0.0.0', port: env.port });
}

main().catch((err) => {
  app.log.error(err);
  process.exit(1);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    app.close().then(() => db.close()).finally(() => process.exit(0));
  });
}
