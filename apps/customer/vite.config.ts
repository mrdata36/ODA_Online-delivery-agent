import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['logo.png', 'oda-icon.svg', 'offline.html'],
      manifest: {
        name: 'ODA — Chakula cha Chuo',
        short_name: 'ODA',
        lang: 'sw',
        description: 'Agiza chakula kutoka migahawa karibu na chuo chako.',
        start_url: '/',
        display: 'standalone',
        theme_color: '#1A3C34',
        background_color: '#F5F7F6',
        icons: [
          { src: '/oda-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/oda-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,png,webp}'],
        navigateFallback: null,
        runtimeCaching: [{
          urlPattern: ({ request, url, sameOrigin }) => sameOrigin && request.mode === 'navigate' && !url.pathname.startsWith('/api/'),
          handler: 'NetworkOnly',
          options: { precacheFallback: { fallbackURL: '/offline.html' } },
        }],
      },
    }),
  ],
});
