# Aria Time

Mobile attendance app: employees check in and out on their own phones, validated against
the geofence of their assigned office, factory or site. Interim system until attendance moves
into Adrenalin HCM (planned June 2027).

The full requirements are in [`docs/`](docs/) (original `.docx` plus a plain-text copy).

## Repository layout

| Folder    | What                                                   | Status      |
|-----------|--------------------------------------------------------|-------------|
| `mobile/` | Employee app for Android and iPhone (Expo / React Native, TypeScript) | Scaffolded |
| `docs/`   | Requirements specification                             |             |
| `portal/` | HR / admin web portal (planned)                        | Not started |
| `api/`    | API server + PostgreSQL/PostGIS ([README](api/README.md)) | Check-in core built |

## Mobile app: getting started

Prerequisites: Node.js 20+ and the **Expo Go** app on your phone (Play Store / App Store).

```bash
cd mobile
npm install
npm start          # scan the QR code with Expo Go (Android) or the Camera app (iPhone)
```

Other scripts:

```bash
npm run android    # open in an Android emulator (needs Android Studio)
npm run ios        # open in the iOS simulator (macOS + Xcode only)
npm run typecheck  # TypeScript check
npm run doctor     # check Expo dependency/config health
```

### Native builds (free prototype path)

The prototype costs nothing: no Apple Developer account ($99/yr), no Google Play account ($25),
no paid cloud. Store publishing is deferred until the company pays for accounts.

Mock-location and rooted/jailbroken detection need native code, which Expo Go can't load.
Until those are added, **Expo Go** is enough on both platforms. After that, build locally:

**Android** (any OS, needs Android Studio or just a USB-connected phone with USB debugging on):

```bash
cd mobile
npx expo run:android --device        # builds and installs a debug build on the phone
```

To share with testers, build an APK and send the file; they allow "install unknown apps".

**iPhone** (on the Mac with Xcode, free Apple ID):

```bash
cd mobile
npm install
npx expo run:ios --device            # pick the plugged-in iPhone
```

In Xcode, sign with your personal Apple ID ("Personal Team"). Limits of free signing:
the app **expires after 7 days** (re-run the command to refresh), only on devices you plug in,
max 3 apps per device, and **no push notifications** (push is release 2 anyway).
The bundle ID must be globally unique; if Xcode rejects `com.ariatime.app`, change it in
`mobile/app.json`. On the iPhone, enable Developer Mode and trust the developer profile
(Settings → General → VPN & Device Management).

EAS cloud builds (`npx eas-cli build`) have a free tier and are fine for Android, but iOS
device builds through EAS require a paid Apple account, so use the Mac for iOS.

## Free prototype stack (everything $0)

The whole prototype — apps, server, database, portal, email — runs on free tiers.
No credit card should be needed; anything that would cost money is stubbed.
Free-tier limits change, so check each provider's current terms when signing up.

| Part | Free choice | Notes / limits |
|------|-------------|----------------|
| Database | **Supabase** free project (PostgreSQL + PostGIS) | Small storage cap; project pauses after about a week with no activity (one click to resume). Locally: Docker `postgis/postgis`. |
| API server | **Node.js + TypeScript on Render** free web service | Sleeps after ~15 min idle, so the first request takes ~30–60 s (fine for a prototype, not for the 3 s target). Locally: `npm run dev`. |
| HR portal | **React, hosted on Vercel / Netlify / Cloudflare Pages** free tier | Static site calling the API. |
| Sign-in | Dev login (employee ID + fixed test code) | Microsoft Entra SSO later, using the company's tenant. SMS codes cost money, so they're faked. |
| Email | Log to console; optionally a free email-API tier (e.g. Resend) | Scheduled reports and approvals are release 2 anyway. |
| Push | Skipped | Release 2; also impossible with free iOS signing. |
| Builds | Local: Xcode on the Mac (iPhone), Android Studio / `expo run:android` (APK) | No Apple ($99/yr) or Google Play ($25) accounts. |
| Code / CI | GitHub (this repo), GitHub Actions free minutes | |

Moving to the company's Azure later is a config change (database URL, API host), not a rewrite,
as long as the API stays plain Node + Postgres and doesn't lean on Supabase-only features.

### App identity

- Display name: **Aria Time**
- Bundle ID / Android package: `com.ariatime.app` — placeholder, change in `mobile/app.json`
  to the company's reverse-domain ID before the first store build.
- Location permission: "when in use" only; background location is disabled, matching the
  spec's "no tracking during the day" rule.
