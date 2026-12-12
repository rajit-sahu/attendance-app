import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API server serves the built portal at /portal/ (same origin as the API),
// so API calls use relative paths like /admin/locations.
// In development, the API routes are proxied to the local API server
// (override with API_TARGET=http://host:port npm run dev).
const API_TARGET = process.env.API_TARGET || 'http://localhost:3000'

// https://vite.dev/config/
export default defineConfig({
  base: '/portal/',
  plugins: [react()],
  server: {
    proxy: {
      // Only whole path segments, so e.g. /media or /administration are not proxied.
      '^/(admin|auth|me|devices|punches|health)(/|\\?|$)': {
        target: API_TARGET,
        changeOrigin: true,
      },
    },
  },
})
