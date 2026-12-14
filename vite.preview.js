import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';

// Static sample only: no Cloudflare plugin, API, credentials, workers or public assets.
const fixture = file => fileURLToPath(new URL('./src/preview/' + file, import.meta.url));
const policy = "default-src 'self'; connect-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'";
export default defineConfig({
  base: './',
  publicDir: false,
  envFile: false,
  build: { outDir: 'dist-preview', sourcemap: false },
  resolve: {
    alias: [
      { find: /^\.\/pages\/Live$/, replacement: fixture('Live.jsx') },
      { find: /^\.\.\/lib\/catalogSource$/, replacement: fixture('catalogSource.js') },
    ],
  },
  plugins: [
    react(),
    {
      name: 'ppstreams-static-demo',
      transformIndexHtml(html) {
        return html.replace(/<link rel="icon"[^>]+>/, '')
          .replace('<html lang="en">', '<html lang="es">')
          .replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">')
          .replace('<body>', '<body><style>body{padding-top:26px}nav.fixed{top:26px}</style><aside style="position:fixed;z-index:150;top:0;left:0;right:0;height:26px;pointer-events:none;text-align:center;border-bottom:1px solid #674911;background:#211c11;color:#ffd378;font:600 12px/26px system-ui">DEMO · Datos y vídeo de prueba</aside>');
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'poster-placeholder.svg',
          source: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720"><rect width="100%" height="100%" fill="#1e2025"/></svg>' });
        this.emitFile({ type: 'asset', fileName: '_headers', source: [
          '/*', '  X-Robots-Tag: noindex, nofollow', '  Referrer-Policy: no-referrer',
          '  Content-Security-Policy: ' + policy + "; frame-ancestors 'none'",
          '',
        ].join('\n') });
      },
    },
  ],
});
