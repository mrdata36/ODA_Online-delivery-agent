import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['logo.png'],
      manifest: {
        name: 'ODA Management',
        short_name: 'ODA Mgmt',
        lang: 'sw',
        description: 'Dashibodi ya Admin, Mama Lishe na Delivery Agents.',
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
      },
    }),
  ],
  server: { port: 5174 },
});
