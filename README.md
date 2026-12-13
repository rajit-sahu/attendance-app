# Aria Time

Mobile attendance app: employees check in and out on their own phones, validated against
the geofence of their assigned office, factory or site. Interim system until attendance moves
into Adrenalin HCM (planned June 2027).

- Requirements: [`docs/requirements.txt`](docs/requirements.txt) (original `.docx` alongside)
- API contract: [`docs/api.md`](docs/api.md)
- **Hosting it: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)** (for company IT)

## Repository layout

| Folder | What |
|---|---|
| `api/` | Server: Node.js + TypeScript (Fastify) + PostgreSQL. Decides every check-in. Also serves the HR website. [README](api/README.md) |
| `portal/` | HR website: React + TypeScript (Vite). Locations and geofence maps, employees, exemptions, attendance, reports, CSV. |
| `mobile/` | Employee app for Android and iPhone: Expo / React Native + TypeScript. |
| `docs/` | Requirements, API contract, deployment guide. |
| `Dockerfile`, `docker-compose.yml` | One image with API + website; Compose file runs it with PostgreSQL. |

## Run everything on your own computer (development)

Needs Node.js 22+. For the database, either Docker (`npm run db:up` in `api/`) or any PostgreSQL 13+.

```bash
# 1. Server
cd api
npm install
cp .env.example .env          # Windows PowerShell: copy .env.example .env
npm run db:up                 # PostgreSQL in Docker on port 5433
npm run db:seed               # optional demo data: employees E001-E005, PIN 1234
npm run dev                   # http://localhost:3000  (creates the admin from .env on first start)

# 2. HR website (second terminal)
cd portal
npm install
npm run dev                   # http://localhost:5173/portal/  (calls the server on :3000)

# 3. Phone app (third terminal)
cd mobile
npm install
# EXPO_PUBLIC_API_URL = your computer's Wi-Fi address, so the phone can reach it
echo EXPO_PUBLIC_API_URL=http://192.168.1.10:3000 > .env
npm start                     # scan the QR code with Expo Go
```

The phone must be on the same Wi-Fi as the computer. Find your computer's address with
`ipconfig` (Windows) or `ipconfig getifaddr en0` (Mac).

## Tests

```bash
cd api && npm test            # server: rules, geofence maths, every endpoint, on a real PostgreSQL (PGlite, in-process)
cd portal && npm run build    # website: type-check + production build
cd mobile && npm run typecheck
```

## Testing the app on your own iPhone without a paid Apple account

On a Mac with Xcode: `cd mobile && npm install && npx expo run:ios --device`, sign with your
personal Apple ID ("Personal Team") in Xcode. The app expires after 7 days (re-run to refresh),
installs only on phones plugged into the Mac, and can't receive push notifications. On the
iPhone, turn on Developer Mode and trust the profile under Settings → General → VPN & Device
Management. For company distribution, see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## App identity

- Display name: **Aria Time**
- Bundle ID / Android package: `com.ariatime.app`, a placeholder. Change it in `mobile/app.json`
  to the company's reverse-domain ID before the first store build.
- Location permission: "when in use" only; background location is disabled, matching the
  spec's "no tracking during the day" rule.

## Brand and fonts

The website and app follow the Aria Holding Brand Book: ARIA Red `#C00000` leads, black and white
are the background, and the Red Circle is the signature device. It is used sparingly: the app's
Check in button, the red dot beside "You are checked in", the dot marking the current page and the
"Checked in now" figure in the HR website, and the geofence circles on the maps. The logo files
are `portal/public/aria-logo.png` (for light backgrounds), `portal/public/aria-logo-white.png`
(for the black sidebar) and `mobile/assets/aria-logo.png`. The app icon is the red dot on white
(`mobile/assets/icon.png` and the `android-icon-*.png` files).

**Helvetica** is a licensed typeface, so it is not included in this repository.

- **HR website:** uses `Helvetica, 'Helvetica Neue', Arial, sans-serif`, the same as
  ariaholding.com. Macs and iPhones show real Helvetica; Windows shows Arial. To show Helvetica
  everywhere, get the company's licensed web font files (`.woff2`) from the brand team, put them in
  `portal/public/fonts/`, and add an `@font-face` rule for `Helvetica` at the top of
  `portal/src/index.css`.
- **Phone app:** iPhones use their built-in Helvetica. Android has no Helvetica, so it uses its
  standard font (Roboto). To use Helvetica on Android too, add the licensed `.ttf` files to
  `mobile/assets/fonts/`, load them with the `expo-font` config plugin in `mobile/app.json`, and
  set `font.family` in `mobile/src/theme.ts` to the font's name.
