import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),

    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',

      registerType: 'autoUpdate',
      injectRegister: 'auto',

      includeAssets: [
        'kyllang-icon.svg',
        'kyllang-192-v2.png',
        'kyllang-512-v2.png',
        'kyllang-maskable-512-v2.png',
        'news-fallback.svg',
      ],

      manifest: {
        id: '/',
        name: 'KYLLANG — News from the Hills',
        short_name: 'KYLLANG',
        description: 'Regional news from Meghalaya and the hills of Northeast India.',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#203B3C',
        theme_color: '#203B3C',

        icons: [
          {
            src: '/kyllang-192-v2.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/kyllang-512-v2.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/kyllang-maskable-512-v2.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },

      injectManifest: {
        minify: false,
        globPatterns: [
          '**/*.{js,css,html,ico,png,svg,webp,woff2}',
        ],
      },
    }),
  ],
})
