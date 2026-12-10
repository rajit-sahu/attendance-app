import { buildApp } from './app.js';
import { PgStore } from './db/pgStore.js';
import { loadEnv } from './env.js';

const env = loadEnv();
const app = buildApp({
  store: PgStore.fromUrl(env.databaseUrl),
  tokenSecret: env.tokenSecret,
  devLoginCode: env.devLoginCode,
  logger: true,
});

// 0.0.0.0 so phones on the same Wi-Fi can reach it at http://<laptop-ip>:PORT
app.listen({ host: '0.0.0.0', port: env.port }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
