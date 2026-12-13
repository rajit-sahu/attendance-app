# Aria Time: work summary (10 to 13 December 2026)

Aria Time is a phone-based attendance system for Aria Holding. It covers about 1,000 employees across
about 30 locations. Staff check in and out on their own phones, and the app confirms they are inside
their workplace's geofence. HR manages locations, employees, attendance and reports in a web portal.
It is an interim system until attendance moves into Adrenalin HCM (planned June 2027).

- **Code:** GitHub repository `rajit-sahu/attendance-app`, branch `main`, latest commit `a37a2d1`
- **Hosting guide for company IT:** `docs/DEPLOYMENT.md` (Docker Compose on one server, or Microsoft Azure)
- **API reference:** `docs/api.md`
- **Requirements:** `docs/requirements.txt` (original `.docx` alongside)

## The parts

| Part | Folder | What it does | Built with |
|---|---|---|---|
| Phone app | `mobile/` | Employees check in and out; shows their last 30 days | Expo (React Native), Android and iPhone |
| HR website | `portal/` | Locations and geofences on a map, employees, attendance, reports | React + Vite, served by the server at `/portal/` |
| Server | `api/` | Geofence check, check-in rules, sign-in, admin API | Fastify + PostgreSQL |
| Packaging | repo root | Server, website and database in one setup | Docker Compose (`docker-compose.yml`) |

Main rules:
- The phone reads its location **only at the moment** of check-in or check-out. There is no background tracking.
- Each employee is tied to one registered phone. HR can reset it from the website.
- A check-out outside the geofence is either **blocked** or **flagged for HR**, set per location.
- A second tap within 2 minutes is ignored.
- Check-ins made without signal are saved on the phone and sent later. Ones older than 24 hours are flagged for HR review.
- Fake-GPS (Android) and rooted or jailbroken phones are flagged.

## What was done

### 1. Built the system (10 to 12 December)
- Set up the repository and the phone app.
- Built the server: geofence check (circles and drawn outlines), check-in and check-out rules, and the endpoints.
- Built the HR website and the admin API.
- Packaged everything with Docker so the company can host it.
- Wrote the deployment guide (`docs/DEPLOYMENT.md`).
- The first plan was free hosting. It changed to company hosting, so the deliverable became a hand-off package the company runs itself.

### 2. Tested end to end on an Android emulator (12 December)
- Set up a geofence at a test location and a test employee.
- **Check-in inside the fence:** accepted.
- **Check-out from 1.2 km away:** refused with a clear message ("You are 1.1 km from … Check-out only works within 150 m").
- **Check-out back inside:** accepted.
- **HR website:** the Attendance page showed all three attempts.
- **A second phone:** signing in as the same employee was blocked ("This is not your registered phone") until HR reset the phone.
- **Bug found and fixed:** if an employee said "No" to Android's "Location Accuracy" prompt, check-in failed with "Couldn't get a GPS reading". The app now falls back to a GPS-only reading and doesn't ask again until it is reopened. Added 4 automated tests (commit `acc1d60`).

### 3. Applied the company's design feedback (13 December)
The feedback was to take the red circle from ariaholding.com and use Helvetica. The work followed the
Aria Holding Brand Book:
- ARIA Red `#C00000` leads.
- Black and white are the background.
- The Red Circle is the signature device, used sparingly.

**HR website**
- Black sidebar with the white logo.
- A red dot marks the current page and the "Checked in now" figure on the dashboard.
- The sign-in page is anchored by one large red circle.
- Geofences are red on the maps.
- The favicon is a red dot.

**Phone app**
- **Check in** is a large red circle, and **Check out** is a black circle.
- A red dot appears beside "You are checked in".
- The logo is on the sign-in and privacy screens.
- The app icon is a red dot on white.

**Font**
- Helvetica is set as the font everywhere.
- It is a licensed typeface, so it is not in the repository.
- Macs and iPhones have it built in. Windows shows Arial and Android shows Roboto until the company adds its licensed font files.
- The README section "Brand and fonts" explains how to add them.

**Checks**
- Phone app: type-check and lint pass, and all 51 automated tests pass.
- Website: lint and production build pass.
- Both were checked by eye on the emulator and in a browser.
- Commit `a37a2d1`.

### 4. Demo set-up (13 December)
- **Demo data loaded:**
  - Locations: Head Office (150 m circle), Central Warehouse (300 m circle) and Lusail Project Site (drawn outline), all around Doha.
  - Employees: 8 demo staff, E1001 to E1008, all with PIN 1234. Some were already checked in so the dashboard isn't empty.
- **Demo recording:** a short screen recording of the website and the phone side by side (see the script below).
- **Demo data export:** `aria-time-demo-data.sql`, a separate file that is not in the repository.
  - It holds the demo locations, employees and check-ins.
  - It contains **no** HR website logins. The company's own admin is created from their settings on first start.
  - Loading steps are at the top of the file.
  - It was tested by loading it into a brand-new database and starting the server on it.

## Running it

**For the company (hosting):** follow `docs/DEPLOYMENT.md`. In short, on a server with Docker:

```bash
git clone <repository> aria-time && cd aria-time
cp .env.example .env            # fill in DB_PASSWORD, TOKEN_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
docker compose up -d --build    # HR website at http://<server>:3000/portal/
```

Put HTTPS in front of it before real phones use it. The server builds the database tables on first
start and creates the first HR admin from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

**For trying the phone app:**
1. Install Expo Go on the phone.
2. In the `mobile/` folder, set `EXPO_PUBLIC_API_URL` in `mobile/.env` to the server's address. For the Android emulator on the same computer, that's `http://10.0.2.2:3000`.
3. Run `npx expo start`.

## Demo script (about 3 minutes)

1. **Website:** sign in. The Dashboard shows how many people are checked in now.
2. **Website:** open Locations and show the geofences on the map.
3. **Website:** open Employees and show an employee's registered phone and PIN setup.
4. **Phone:** tap the red **Check in** circle. It shows "Checked in at Head Office", and a red dot appears.
5. **Website:** refresh the Dashboard. "Checked in now" goes up by one.
6. **Phone:** move outside the fence (on the emulator, change its GPS) and tap **Check out**. It's refused with the distance shown.
7. **Website:** open Attendance. The refused attempt is recorded.
8. **Phone:** move back inside and tap **Check out**. This time it's accepted.
9. **Website:** open Reports and download the CSV.

Wait at least 2 minutes between steps 4 and 6, because a second tap sooner than that is ignored.

## Open items and things to know

1. **Helvetica font files:** needed from the brand team to show Helvetica on Windows and Android (see the README's "Brand and fonts").
2. **App ID:** `com.ariatime.app` is a placeholder. Change it in `mobile/app.json` to the company's ID before the first store build.
3. **Store accounts:** distributing the app needs company Apple Developer and Google Play accounts. TestFlight and Google Play internal testing are the quickest routes for a pilot (see `docs/DEPLOYMENT.md`).
4. **Expo Go version:** Expo Go is a testing tool only. Its next store version will only support Expo SDK 59, and this app is on SDK 58. Turn off auto-update for Expo Go on test phones. For the real rollout, build the app itself as described in `docs/DEPLOYMENT.md` → "Mobile app".
5. **Privacy notice (not yet investigated):** twice during testing, a fresh install started from the developer tools skipped the first-run privacy notice and went straight to sign-in. Otherwise it showed correctly. Check this on a proper app build.
6. **Demo data:** the demo staff who checked in on 13 December never checked out, so they count as missed check-outs on later days. Don't load the demo data on the live system.
7. **Not built yet** (listed in `docs/DEPLOYMENT.md` → "Not in this version yet"):
   - Microsoft single sign-on
   - Manager and location-admin roles
   - Excel bulk upload
   - Correction requests and approvals
   - Scheduled email reports and push reminders
   - The remaining reports and the Adrenalin export
   - Holidays and late arrivals
   - Fake-GPS detection on iPhone
