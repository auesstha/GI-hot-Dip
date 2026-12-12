import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Use our own static manifest.json — do NOT inject or generate one
      manifest: false,
      injectRegister: null,   // We register the SW manually in index.html
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'manifest.json'],
      workbox: {
        // SW filename must match what index.html registers
        swDest: 'dist/sw.js',
        // Cache all static assets; no runtime data caching (online-only app)
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,webmanifest,json}'],
        runtimeCaching: [],
        // Allow SW to control the full origin
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api/, /^\/sw\.js/],
      },
    }),
    cloudflare(),
  ],
})
