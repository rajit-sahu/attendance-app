# Aria Time: deployment guide

This guide is for the IT team that will host Aria Time. It covers the server
(API + HR website), the database, and building the employee mobile app.

## What you are deploying

| Part | What it is | Where it runs |
|---|---|---|
| **Server** | One Node.js app: the API the phones call, plus the HR website at `/portal/` | One Docker container (or Node.js 22+ directly) |
| **Database** | PostgreSQL 13 or newer. No extensions needed. | Managed PostgreSQL (e.g. Azure Database for PostgreSQL Flexible Server) or the bundled container |
| **Mobile app** | Android and iPhone app, built with Expo / React Native | Company app distribution or the stores |

The server applies database changes (migrations) automatically every time it starts.
It is stateless, so you can run more than one copy behind a load balancer.

```
 phones ──HTTPS──▶ ┌──────────────────────────┐      ┌────────────┐
                   │ Aria Time server :3000    │ ───▶ │ PostgreSQL │
 HR browser ─HTTPS▶│  /…        API            │      └────────────┘
                   │  /portal/  HR website     │
                   └──────────────────────────┘
```

## Settings (environment variables)

| Variable | Required | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string, e.g. `postgres://user:pass@host:5432/aria_time` |
| `DATABASE_SSL` | for managed DBs | `true` to connect with TLS (needed for Azure / AWS managed PostgreSQL) |
| `TOKEN_SECRET` | yes | Long random string (32+ characters) used to sign sign-in tokens. Keep it secret; changing it signs everyone out. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | first start | The first HR admin, created only if no admin exists yet. Password at least 10 characters. Remove after first start if you like. |
| `PORT` | no | Port to listen on (default 3000) |
| `PORTAL_DIR` | set in image | Folder with the built HR website. Already set in the Docker image. |

## Option A: one server with Docker Compose (simplest)

On any Linux server or VM with Docker:

```bash
git clone <this repository> aria-time && cd aria-time
cp .env.example .env        # fill in DB_PASSWORD, TOKEN_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
docker compose up -d --build
docker compose logs -f app  # wait for "Server listening"
```

Then put HTTPS in front (required: phones refuse plain HTTP in release builds). Any reverse
proxy works: the company's existing load balancer or gateway, nginx, or Caddy. With Caddy:

```
attendance.example.com {
    reverse_proxy localhost:3000
}
```

Open `https://attendance.example.com/portal/` and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

Backups: the database lives in the `aria_pg` Docker volume. Schedule `pg_dump` daily
(spec: keep 30 days, test a restore before go-live), e.g.
`docker compose exec -T db pg_dump -U aria aria_time | gzip > aria-$(date +%F).sql.gz`.

## Option B: Microsoft Azure

1. **Database**: create *Azure Database for PostgreSQL – Flexible Server* (PostgreSQL 16 or 17).
   Create a database `aria_time`. Allow access from the app (VNet integration or firewall rule).
   Turn on automated backups (retention ≥ 30 days) and geo-redundancy if required.
   Connection string: `postgres://<user>:<password>@<server>.postgres.database.azure.com:5432/aria_time`
   and set `DATABASE_SSL=true`.
2. **Image**: build and push the image to Azure Container Registry:
   ```bash
   az acr build --registry <registry> --image aria-time:1 .
   ```
3. **App**: create an *Azure Container App* (or *App Service for Containers*) from that image.
   Ingress: external, target port 3000, HTTPS only. Set the environment variables above;
   put `TOKEN_SECRET`, `ADMIN_PASSWORD` and the database password in secrets / Key Vault.
   Health probe: `GET /health`. Minimum 1 replica (2 for resilience).
4. Add the company domain (e.g. `attendance.company.com`) with a managed certificate.
5. Open `https://attendance.company.com/portal/` and sign in.

Any other platform that runs a container with environment variables and a PostgreSQL
database works the same way (AWS ECS + RDS, Google Cloud Run + Cloud SQL, on-premises Docker).

### Data location

Choose the Azure region (and database region) that IT and Legal confirm for the countries
involved; the spec requires meeting the strictest applicable data-residency rule.

## First-time setup in the HR website

1. **Admin users**: add at least one more HR admin (the spec asks for two, so nobody is locked out).
2. **Locations**: add each office/factory/site and draw its geofence on the map
   (drop a pin + radius, or draw a polygon; you can paste `lat, lng` from Google Maps).
   Suggested radius: 100–200 m for offices, 300–500 m for factories.
3. **Employees**: add each employee with the same ID used in Adrenalin, their primary location,
   any extra locations, and attendance mode (On-site / Multi-site / Exempt). Set a sign-in PIN
   (4–8 digits) and give it to the employee privately.
4. **Exemptions**: for remote/travelling staff, set mode to *Exempt* and add an exemption with dates.

## Mobile app

The app lives in `mobile/`. It needs to know the server address at build time:

```bash
cd mobile
echo EXPO_PUBLIC_API_URL=https://attendance.company.com > .env
npm install
```

### Build options

- **EAS Build (Expo's cloud build service; easiest, works from Windows):**
  `npx eas-cli@latest build --platform android` and `--platform ios`. Needs a free Expo account.
  iOS builds need the company's Apple Developer account (see below).
- **Local builds:** Android with Android Studio (`npx expo run:android --variant release`),
  iPhone on a Mac with Xcode (`npx expo prebuild` then archive in Xcode).

Before the first store build, change the app ID `com.ariatime.app` in `mobile/app.json`
(`ios.bundleIdentifier`, `android.package`) to the company's own reverse-domain ID,
e.g. `com.company.ariatime`. It can't be changed after publishing.

### Distribution (needs company accounts)

| Platform | Account | How employees install |
|---|---|---|
| iPhone | Apple Developer Program, organisation membership (US$99/yr), or Apple Developer Enterprise / Apple Business Manager for private apps | App Store (can be unlisted), TestFlight for pilots, or company MDM (e.g. Intune) |
| Android | Google Play Console (US$25 once), or none for direct install | Play Store (can be private to the company's managed Google Play), or the APK file via MDM / direct download |

For the pilot (about 50 people), TestFlight and Google Play internal testing are the quickest routes.

## Checking it works

- `GET https://<server>/health` returns `{"ok":true}`.
- In the HR website: add a location where you are standing, add yourself as an employee with a PIN.
- On a phone: install the app, sign in with your employee ID and PIN, press **Check in**.
  You should see "Checked in at <location>, <time>", and the punch appears under **Attendance**.
- Step 50 m outside the fence and try again: it is refused with the distance shown.

## Optional: demo data

To try the system with sample data (two Riyadh locations, employees E001–E005, PIN 1234),
run once against a **test** database: `cd api && npm install && npm run db:seed`
(with `DATABASE_URL` set). Do not run it on the live system.

## Not in this version yet

These are in the spec but not built yet; the system works without them:

- Microsoft (Entra ID) single sign-on. Employees sign in with employee ID + PIN for now.
- Scoped roles for line managers and location admins (only HR admins can use the website).
- Excel bulk upload of employees, locations and exemptions.
- Correction requests and approvals, scheduled email reports, push reminders.
- Remaining reports (employee summary, location/site/department summaries, absentees) and the Adrenalin export.
- Weekends/public holidays in the absentee count; late arrivals.
- Fake-GPS detection on iPhone: iOS doesn't tell apps about mock locations. Android fake-GPS
  detection and the rooted/jailbroken phone check (Expo's experimental check, both platforms) are in.
  The server's geofence check and server clock apply to every phone regardless.
