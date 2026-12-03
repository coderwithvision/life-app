import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { nativeId } from './scripts/native-id.mjs';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  // `vite build --mode mobile` produces the bundle that goes inside the Android/iOS app.
  // A service worker/PWA manifest is pointless (and can cause stale-cache bugs) inside a native shell.
  const isMobileBuild = mode === 'mobile';
  // Live updates: which build this is, and which native shell it fits (see scripts/native-id.mjs, LIVE_UPDATES.md).
  const NATIVE_ID = nativeId('.', env);
  const BUILD_ID = process.env.GITHUB_RUN_NUMBER || '0';
  return {
    define: {
      __BUILD_ID__: JSON.stringify(BUILD_ID),
      __NATIVE_ID__: JSON.stringify(NATIVE_ID),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'native-id-file',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'native-id.txt', source: NATIVE_ID });
        },
      },
      !isMobileBuild && VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'Life Management OS',
          short_name: 'Life',
          description: 'A comprehensive life tracking app integrating tasks, projects, goals, routines, and expenses.',
          theme_color: '#0f172a',
          background_color: '#0f172a',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        },
        // Off while developing: a cached service worker is the #1 reason "my change isn't showing up".
        devOptions: {
          enabled: false,
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
    },
  };
});
