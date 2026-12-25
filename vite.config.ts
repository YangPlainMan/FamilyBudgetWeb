import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const packageJson = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { version: string }

export default defineConfig(() => {
  const base = process.env.BASE_PATH || '/'

  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(packageJson.version)
    },
    plugins: [
      react(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['icons/icon.svg'],
        manifest: {
          name: 'FamilyBudget',
          short_name: 'FamilyBudget',
          description: '家庭预算记账',
          lang: 'zh-CN',
          theme_color: '#FFF7EF',
          background_color: '#FFF7EF',
          display: 'standalone',
          start_url: '.',
          scope: '.',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        },
        workbox: {
          navigateFallback: 'index.html',
          // PNG icons are requested by the OS/browser directly (install,
          // splash, manifest), so keep them out of the upfront precache
          // download and cache them lazily on first use instead.
          globPatterns: ['**/*.{js,css,html,svg,woff2}'],
          importScripts: ['push-sw.js'],
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: /\/icons\/.*\.(?:png|svg)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'icons',
                expiration: {
                  maxEntries: 16,
                  maxAgeSeconds: 30 * 24 * 60 * 60
                }
              }
            }
          ]
        }
      })
    ]
  }
})
