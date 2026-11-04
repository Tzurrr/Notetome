/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Tauri sets TAURI_ENV_* while running its before{Dev,Build}Command.
const isTauri = Boolean(process.env.TAURI_ENV_PLATFORM);

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the site from /Notetome/; Tauri loads files relatively.
  base: isTauri ? './' : command === 'build' || isPreview ? '/Notetome/' : '/',
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: 'es2022',
    sourcemap: false,
    // One editor bundle (CodeMirror included) is the whole app; ~145 kB gzipped.
    chunkSizeWarningLimit: 600,
  },
  plugins: [
    // The website is an installable, offline PWA. The desktop app doesn't need
    // a service worker, so there the plugin only stubs `virtual:pwa-register`.
    VitePWA({
      disable: isTauri,
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Notetome',
        short_name: 'Notetome',
        description: 'A notepad that thinks ahead.',
        lang: 'en',
        display: 'standalone',
        background_color: '#fbfaf7',
        theme_color: '#fbfaf7',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // "Open with Notetome" for text files once the app is installed.
        file_handlers: [
          { action: './', accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] } },
        ],
        launch_handler: { client_mode: ['focus-existing', 'auto'] },
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // The desktop-only code never runs in a browser.
        globIgnores: ['**/desktop-*.js'],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
}));
