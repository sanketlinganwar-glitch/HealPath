import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const BASE_PATH = process.env.VITE_BASE || '/';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        clientsClaim: true,
        skipWaiting: true,
        navigateFallbackDenylist: [/^\/api\//],
      },
      includeAssets: ['hospital-cross.svg', 'pwa-192x192.png', 'pwa-512x512.png'],
      manifest: {
        name: 'HealPath - Hospital Queue & Staff Management',
        short_name: 'HealPath',
        description: 'Smart Hospital Token, Queue Management & Staff Dashboard',
        theme_color: '#007C9E',
        background_color: '#f4fafc',
        display: 'standalone',
        start_url: BASE_PATH,
        scope: BASE_PATH,
        icons: [
          {
            src: 'hospital-cross.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any'
          },
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
  base: BASE_PATH,
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const pkgPath = id.replace(/\\/g, '/');
          if (!pkgPath.includes('/node_modules/')) return undefined;
          if (pkgPath.includes('/html5-qrcode/')) return 'vendor-qr-scanner';
          if (pkgPath.includes('/qrcode/')) return 'vendor-qr-gen';
          if (pkgPath.includes('/lucide-react/')) return 'vendor-icons';
          if (
            pkgPath.includes('/react-router') ||
            pkgPath.includes('/react-dom/') ||
            pkgPath.includes('/react/')
          ) {
            return 'vendor-react';
          }
          return 'vendor-misc';
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      }
    }
  }
});
