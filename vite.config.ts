import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

// The service worker's notification handlers (PLAN §7.7), imported by the
// generated sw.js. The hash in the URL changes sw.js whenever they change, so
// phones pick up a new version the usual way.
const pushSwHash = createHash('sha256')
  .update(readFileSync(new URL('./public/push-sw.js', import.meta.url)))
  .digest('hex')
  .slice(0, 12)

// Mirrors nginx's `location = /signin { return 302 /; }` so the sign-in flow
// behaves the same in dev. In production this path forces a real trip through
// Cloudflare Access because the service worker never answers it (see PLAN §8).
function signinRedirect(): Plugin {
  const redirect = (_req: IncomingMessage, res: ServerResponse) => {
    res.statusCode = 302
    res.setHeader('Location', '/')
    res.setHeader('Cache-Control', 'no-store')
    res.end()
  }
  return {
    name: 'signin-redirect',
    configureServer: (server) => void server.middlewares.use('/signin', redirect),
    configurePreviewServer: (server) => void server.middlewares.use('/signin', redirect),
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isMock = env.VITE_MOCK === '1'
  const target = env.BAMBUDDY_URL?.replace(/\/+$/, '')
  const captureTarget = env.CAPTURE_URL?.replace(/\/+$/, '')

  if (!isMock && !target && mode !== 'production') {
    console.warn(
      'BAMBUDDY_URL is not set. Copy .env.example to .env.local, or run `npm run dev:mock`.',
    )
  }

  // The dev server stands in for nginx: one origin, /api proxied to Bambuddy
  // on the LAN, including the WebSocket and the MJPEG camera stream, and
  // /training and /notifications to a capture service when CAPTURE_URL is set.
  const proxy: Record<string, ProxyOptions> | undefined =
    target && !isMock
      ? {
          '/api': { target, changeOrigin: true, ws: true },
          ...(captureTarget
            ? {
                '/training': { target: captureTarget },
                '/notifications': { target: captureTarget },
              }
            : {}),
        }
      : undefined

  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    },
    plugins: [
      react(),
      tailwindcss(),
      signinRedirect(),
      VitePWA({
        // A new version waits until the app tells it to take over, and the app
        // registers the service worker itself: iOS never checks for updates
        // when a home-screen app comes back from the background, so
        // src/state/updates.ts does, and reloads at a safe moment.
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.ico', 'icon.svg', 'apple-touch-icon-180x180.png'],
        manifest: {
          id: '/',
          name: 'Bambuddy Go',
          short_name: 'Print',
          description: 'Check on and run your printer from your phone.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          // No `orientation`: a portrait lock would block the landscape camera view.
          background_color: '#0b0f14',
          theme_color: '#0b0f14',
          icons: [
            { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'maskable-icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // Precache the app shell only. There are deliberately no runtime
          // routes: requests that match no route never pass through the service
          // worker, so /api data is never served from cache and Safari can
          // stream the MJPEG camera (see PLAN §8).
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest}'],
          // Imported, not precached: sw.js loads it itself.
          globIgnores: ['push-sw.js'],
          importScripts: [`push-sw.js?v=${pushSwHash}`],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/signin/,
            /^\/training\//,
            /^\/notifications\//,
          ],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    server: { host: true, proxy },
    preview: { host: true, proxy },
  }
})
