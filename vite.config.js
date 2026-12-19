import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Offline (docs/02 §3.7): the service worker precaches the app shell, the 3D models, textures, fonts and
// photos, so the app opens in airplane mode after one visit. The map DATA is not cached here: the app keeps
// a versioned copy in IndexedDB (src/data/api/snapshot.js). The admin panel is never cached.
// NO_PWA=1 and BASE=./ make a self-contained demo copy (e.g. for a hosted preview where service workers are not allowed).
// BASE=/Navispace-psg-realstic/ builds the copy hosted on GitHub Pages (a sub-folder of the site): the
// manifest, the offline fallback and the admin exclusion follow it.
const BASE = process.env.BASE || '/';
const ROOT = BASE.startsWith('/') ? BASE : '/';
export default defineConfig({
  base: BASE,
  plugins: [
    VitePWA({
      disable: process.env.NO_PWA === '1',
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'NaviSpace — PSG Hospitals',
        short_name: 'NaviSpace',
        description: 'Find your way around PSG Hospitals in 3D, even offline.',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        background_color: '#0f1b33',
        theme_color: '#0f1b33',
        icons: [
          { src: `${BASE}icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
          { src: `${BASE}icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
          { src: `${BASE}icons/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,webp,glb,jpg,png,svg}'],
        globIgnores: ['admin/**'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: `${ROOT}index.html`,
        navigateFallbackDenylist: [new RegExp(`^${ROOT}admin`)],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
});
