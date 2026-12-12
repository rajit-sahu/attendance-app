# Aria Time HR portal

React + TypeScript (Vite) web portal for HR admins: locations and geofences, employees,
exemptions, attendance, reports, admin users and the audit log. It talks only to the
"HR website (admin) endpoints" in [`docs/api.md`](../docs/api.md).

```bash
cd portal
npm install
npm run dev        # http://localhost:5173/portal/ ; API calls are proxied to http://localhost:3000
npm run build      # type-check + production build into dist/
npm run lint       # oxlint
npm run preview    # serve dist/ locally
```

To proxy to an API on another address in development: `API_TARGET=http://localhost:4000 npm run dev`.

## How it fits with the API server

- Built with `base: '/portal/'`; the router uses basename `/portal`. The API server should serve
  `dist/` at `/portal/` and answer any other `/portal/*` path with `dist/index.html`
  (client-side routes such as `/portal/locations/<id>`).
- API calls are relative (`/admin/...`), same origin. The admin token from `POST /admin/login` is kept
  in `localStorage` and sent as `Authorization: Bearer …`; any 401 returns the user to sign-in.
- CSV downloads fetch the same report URL with `format=csv` (with the auth header) and save the blob.
- Maps use Leaflet with OpenStreetMap tiles (no API key).

## Layout

```
src/
  api.ts              all HTTP calls and types (matches docs/api.md)
  AuthProvider.tsx    sign-in state; auth-context.ts has the hook
  format.ts geo.ts filters.ts   labels, coordinate helpers, report filters
  useLoad.ts useCsvDownload.ts  data-loading hooks
  components/         layout, maps, filters bar, small UI pieces
  pages/              one file per screen (+ locationForm.ts for the location form logic)
```
