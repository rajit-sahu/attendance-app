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
| `api/`    | API server + PostgreSQL/PostGIS (planned)              | Not started |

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

### Native builds

Mock-location and rooted/jailbroken detection need native code, which Expo Go can't load.
Once those are added, use a development build instead of Expo Go:

```bash
npx eas-cli@latest build --profile development --platform android   # or ios
```

EAS builds in the cloud, so iPhone builds don't need a Mac. Publishing to the App Store needs an
Apple Developer account; Google Play needs a Play Console account.

### App identity

- Display name: **Aria Time**
- Bundle ID / Android package: `com.ariatime.app` — placeholder, change in `mobile/app.json`
  to the company's reverse-domain ID before the first store build.
- Location permission: "when in use" only; background location is disabled, matching the
  spec's "no tracking during the day" rule.
