import { existsSync } from 'node:fs';

/** Reads settings from the environment, loading .env first if present. */
export function loadEnv() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const need = (name: string) => {
    const v = process.env[name];
    if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env.`);
    return v;
  };
  return {
    databaseUrl: need('DATABASE_URL'),
    port: Number(process.env.PORT ?? 3000),
    tokenSecret: need('TOKEN_SECRET'),
    devLoginCode: need('DEV_LOGIN_CODE'),
  };
}
