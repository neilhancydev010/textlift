import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { coreVersion, langVersion } from './scripts/copy-ocr-files.mjs';

/**
 * connect-src 'self' is the privacy promise, enforced by the browser: no
 * script here can send data to another origin. Workers start from blob: URLs
 * so that they inherit this policy (see src/lib/worker.ts).
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "img-src 'self' blob: data:",
  "style-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Only in the build: the dev server needs inline styles and a websocket.
const csp = (): Plugin => ({
  name: 'textlift-csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

export default defineConfig({
  // Relative, so the same build works under any repository name.
  base: './',
  define: {
    __CORE_VERSION__: JSON.stringify(coreVersion),
    __LANG_VERSION__: JSON.stringify(langVersion),
  },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['harfbuzzjs'] },
  plugins: [
    csp(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeManifestIcons: false,
      manifest: {
        name: 'TextLift',
        short_name: 'TextLift',
        description: 'Turn photos and scans of pages into text that keeps the page layout.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#e6e9f2',
        theme_color: '#1d2f86',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,wasm,ttf,woff2,svg,png}'],
        // The engine and languages are large, so only the ones used are kept
        // (by src/lib/assets.ts, in this same cache).
        globIgnores: ['ocr/**'],
        maximumFileSizeToCacheInBytes: 4_000_000,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/ocr/'),
            handler: 'CacheFirst',
            options: { cacheName: 'textlift-ocr' },
          },
        ],
      },
    }),
  ],
});
