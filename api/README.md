# Aria Time API

Node.js + TypeScript (Fastify) server with PostgreSQL/PostGIS. It has the final say on every
check-in: the phone only sends its GPS reading.

## Run locally (free)

```bash
npm install
cp .env.example .env      # Windows PowerShell: copy .env.example .env
npm run db:up             # PostgreSQL + PostGIS in Docker, on port 5433
npm run db:migrate        # create tables
npm run db:seed           # sample locations + employees E001-E005
npm run dev               # http://localhost:3000, auto-restarts on change
```

Sign in with any sample employee ID and the code in `DEV_LOGIN_CODE` (default `000000`).
Sample employees: E001 on-site, E002 multi-site, E003 exempt, E004 exited, E005 no phone yet.
Seeded locations are in Riyadh. Edit `src/db/seed.ts` (or the `locations` table) to put a
fence where you can stand, to test for real.

## Tests

```bash
npm test          # unit + API tests; DB tests run too when DATABASE_URL is set
npm run typecheck
```

## Endpoints so far

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness check |
| POST | `/auth/login` | `{ employeeCode, code }` → `{ token }` (prototype sign-in) |
| POST | `/devices/register` | Bind this phone; 409 if another phone is bound |
| GET | `/me` | Profile, attendance mode, allowed geofences, checked-in status |
| POST | `/punches` | Check in/out; returns accepted / refused (with reason) / ignored (double tap) |

Send the token as `Authorization: Bearer <token>`.

## Code map

- `src/geofence.ts`: haversine distance, circle and polygon checks
- `src/punchRules.ts`: the validation rules from the spec, in order (pure function)
- `src/punchService.ts`: loads data, applies rules, stores every attempt
- `src/app.ts`: HTTP routes; `src/server.ts`: entry point
- `src/db/`: PostgreSQL store, migrations, seed data
