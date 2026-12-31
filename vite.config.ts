import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {PUBLIC_ORIGIN} from './src/lib/publicSite.ts';

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'public-site-url',
        transformIndexHtml: (html: string) => html.replaceAll('%PUBLIC_ORIGIN%', PUBLIC_ORIGIN),
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png', 'llms.txt'],
        manifest: {
          id: '/',
          name: 'ayudaecuador.online — Ayuda Humanitaria Verificada',
          short_name: 'AyudaEC',
          description: 'Coordinación cívica verificada, seguimiento QR de donaciones, reportes de infraestructura, mensajería interna y operación offline-first para Ecuador.',
          theme_color: '#2f5d4f',
          background_color: '#f4f1ea',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          lang: 'es-EC',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // El servidor resuelve estos enlaces y puede devolver 302, 404 o 410.
          navigateFallbackDenylist: [/^\/r\//i, /^\/api\//i],
          // Solo la portada usa el respaldo de la app: las rutas desconocidas deben llegar al 404 real.
          navigateFallbackAllowlist: [/^\/(?:index\.html)?(?:\?.*)?$/],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,txt}'],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          // El panel pesa más que toda la app pública: no se descarga por adelantado,
          // se guarda la primera vez que alguien lo abre. compartir.png solo la leen las redes sociales.
          // Los lectores de boletines y de fotos solo se bajan al usarlos.
          globIgnores: ['**/AdminApp-*', '**/BulletinReader-*', '**/readPdf-*', '**/readPhoto-*', '**/worker.min-*', '**/tesseract-core-*', 'compartir.png'],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/AdminApp-[^/]+\.(?:js|css)$/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'ayudaec-panel',
                expiration: { maxEntries: 8 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              // Límites de la provincia que alguien ya miró: sirven sin señal
              urlPattern: /\/geo\/parroquias\/\d{2}\.geojson$/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'ayudaec-limites',
                expiration: { maxEntries: 25 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              // Dibujo de los cantones para el mapa de lluvia: sirve sin señal a quien ya lo abrió
              urlPattern: /\/geo\/cantones-dibujo\.json$/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'ayudaec-limites',
                expiration: { maxEntries: 25 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              // Troncales de la provincia de una vía que alguien ya eligió: sirven sin señal
              urlPattern: /\/geo\/rutas\/\d{2}\.geojson$/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'ayudaec-rutas',
                expiration: { maxEntries: 24 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /\/api\/(?:public\/centers|v1\/public\/offline-pack\.lnd|v1\/infrastructure|v1\/emergencies|v1\/donations|v1\/sync\/manifest\.json)/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'ayudaec-offline-data',
                networkTimeoutSeconds: 4,
                expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 7 },
                cacheableResponse: { statuses: [0, 200] },
                // NetworkFirst también puede devolver una copia con señal si el servidor tarda o falla.
                plugins: [{
                  cachedResponseWillBeUsed: async ({ request, cachedResponse }) => {
                    if (!cachedResponse || cachedResponse.status !== 200 ||
                        !/\/api\/v1\/donations\/[^/]+\/qr$/.test(new URL(request.url).pathname)) return cachedResponse;
                    const headers = new Headers(cachedResponse.headers);
                    headers.set('X-AyudaEC-Cached', '1');
                    return new Response(cachedResponse.body, { headers });
                  },
                }],
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // Vite sirve la raíz del proyecto en desarrollo: nunca exponer reportes privados ni secretos.
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/uploads/**'] },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
