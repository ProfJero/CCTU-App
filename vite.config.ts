import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'apple-touch-icon.png', 'images/logo.png', 'images/badge-72.png'],
      manifest: {
        id: '/home',
        name: 'CCTU SRC — Student App',
        short_name: 'CCTU SRC',
        description: 'Official Students’ Representative Council app for Cape Coast Technical University',
        lang: 'en-GB',
        theme_color: '#003366',
        background_color: '#f8f9ff',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/home',
        categories: ['education', 'social'],
        icons: [
          { src: '/images/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/images/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // Logo inside the 80% safe zone so Android's circle/squircle masks never crop it
          { src: '/images/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/images/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Social Hub', short_name: 'Social', url: '/community/social', icons: [{ src: '/images/shortcut-96.png', sizes: '96x96', type: 'image/png' }] },
          { name: 'Marketplace', short_name: 'Market', url: '/community/marketplace', icons: [{ src: '/images/shortcut-96.png', sizes: '96x96', type: 'image/png' }] },
          { name: 'Timetable', short_name: 'Timetable', url: '/toolkit/timetable', icons: [{ src: '/images/shortcut-96.png', sizes: '96x96', type: 'image/png' }] },
        ],
        screenshots: [
          { src: '/images/screenshots/mobile-home.png', sizes: '750x1624', type: 'image/png', form_factor: 'narrow', label: 'Home: news, quick actions and deadlines' },
          { src: '/images/screenshots/mobile-toolkit.png', sizes: '750x1624', type: 'image/png', form_factor: 'narrow', label: 'Toolkit: timetable, GPA and tasks' },
          { src: '/images/screenshots/desktop-home.png', sizes: '1366x768', type: 'image/png', form_factor: 'wide', label: 'CCTU SRC on desktop' },
        ],
      },
      workbox: {
        importScripts: ['/push-sw.js'],
        cleanupOutdatedCaches: true,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        // _worker.js is the Pages router (served by Cloudflare, not as a file): never precache it.
        globPatterns: ['**/*.{js,css,html,png,webp,svg}'],
        globIgnores: ['_worker.js', 'images/screenshots/**', 'push-sw.js'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
          {
            urlPattern: /^https:\/\/res\.cloudinary\.com\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'media', expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
        ],
      },
    }),
  ],
  build: {
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@supabase')) return 'supabase'
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react'
          if (id.includes('node_modules/@tanstack')) return 'query'
        },
      },
    },
  },
})
