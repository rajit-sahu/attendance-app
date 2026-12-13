// Builds the HR website and the API and puts a ready-to-deploy Vercel project in deploy/vercel/out:
//   public/portal/  the HR website (served as static files at /portal/)
//   server/         the compiled API (api/dist)
//   api/index.js    the Vercel Function that runs the API (handler.js)
// Usage: node deploy/vercel/build.mjs, then deploy deploy/vercel/out with the Vercel CLI.
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const out = join(here, 'out');
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });

run('npm run build', join(root, 'portal'));
run('npm run build', join(root, 'api'));

// Replace everything except .vercel (the CLI's link to the Vercel project).
for (const name of ['api', 'server', 'public', 'node_modules', 'package.json', 'package-lock.json', 'vercel.json']) {
  rmSync(join(out, name), { recursive: true, force: true });
}
mkdirSync(join(out, 'api'), { recursive: true });
cpSync(join(root, 'api', 'dist'), join(out, 'server'), { recursive: true });
cpSync(join(root, 'portal', 'dist'), join(out, 'public', 'portal'), { recursive: true });
cpSync(join(here, 'handler.js'), join(out, 'api', 'index.js'));
cpSync(join(here, 'vercel.json'), join(out, 'vercel.json'));

// The API's dependencies, without its scripts (so Vercel runs no build step).
const pkg = JSON.parse(readFileSync(join(root, 'api', 'package.json'), 'utf8'));
delete pkg.scripts;
pkg.engines = { node: '24.x' }; // same Node.js as the Docker image (">=22" would pick the newest)
writeFileSync(join(out, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
cpSync(join(root, 'api', 'package-lock.json'), join(out, 'package-lock.json'));
// Never upload local settings (the Vercel CLI writes .env.local here) or installed packages.
writeFileSync(join(out, '.vercelignore'), '.env*\nnode_modules\n');

console.log(`\nVercel bundle ready: ${out}`);
