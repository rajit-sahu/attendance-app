import { existsSync } from 'node:fs';

/** Reads settings from the environment, loading .env first if present. See .env.example. */
export function loadEnv() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const need = (name: string) => {
    const v = process.env[name];
    if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
    return v;
  };
  return {
    databaseUrl: need('DATABASE_URL'),
    /** Set DATABASE_SSL=true for managed databases (Azure, AWS) that require TLS. */
    databaseSsl: process.env.DATABASE_SSL === 'true',
    port: Number(process.env.PORT ?? 3000),
    tokenSecret: need('TOKEN_SECRET'),
    /** First HR admin, created on start-up only if no admin users exist yet. */
    adminEmail: process.env.ADMIN_EMAIL,
    adminPassword: process.env.ADMIN_PASSWORD,
    /** Folder with the built HR website (portal/dist). Served at /portal/ when set and present. */
    portalDir: process.env.PORTAL_DIR,
  };
}
