# Aria Time server (API + HR website host)

Node.js + TypeScript (Fastify) with PostgreSQL 13+. It has the final say on every check-in:
the phone only sends its GPS reading. In production it also serves the built HR website at `/portal/`.
The full HTTP contract is in [`../docs/api.md`](../docs/api.md); hosting is in
[`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md).

## Run locally

```bash
npm install
cp .env.example .env      # Windows PowerShell: copy .env.example .env
npm run db:up             # PostgreSQL in Docker on port 5433 (or point DATABASE_URL at any PostgreSQL)
npm run db:seed           # optional demo data: two Riyadh locations, employees E001-E005, PIN 1234
npm run dev               # http://localhost:3000, restarts on change
```

On start the server applies database migrations and, if there is no HR admin yet, creates one
from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

## Tests

```bash
npm test          # all tests; uses PGlite (real PostgreSQL in WebAssembly), no Docker needed
npm run typecheck
npm run build     # compiles to dist/ (and copies the SQL migrations)
```

## Code map

| Path | What |
|---|---|
| `src/geofence.ts` | Haversine distance, circle and polygon (incl. concave) checks |
| `src/punchRules.ts` | The spec's validation rules, in order, as one pure function |
| `src/punchService.ts` | Loads the employee, applies the rules, stores every attempt (online or offline) |
| `src/app.ts` | Mobile app routes, website hosting |
| `src/admin/routes.ts` | HR website routes (locations, employees, exemptions, users, audit) |
| `src/admin/reports.ts` | Punch detail, daily register, who is in now, dashboard |
| `src/db/` | Database access, migrations (`migrations/*.sql`), demo seed |
| `src/server.ts` | Entry point: migrate, ensure first admin, listen |

## Rules worth knowing

- Times are stored in UTC and shown in each employee's time zone.
- Punches are never updated or deleted (database rules enforce this).
- A check-out belongs to the day of its check-in (night shifts).
- An open check-in older than 16 hours is a missed check-out.
- Offline punches are recorded at the time they were made and flagged for review if more than 24 hours old.
- Employee tokens and admin tokens are separate; neither works on the other's routes.
