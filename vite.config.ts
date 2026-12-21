import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Tizen serves the packaged widget over a file://-style scheme. External ES
// modules (<script type="module" src>) are fetched with CORS and fail from an
// opaque file origin — the bundle silently never runs and the screen stays
// black. viteSingleFile INLINES all JS+CSS into index.html, so there is no
// external fetch at all (inline module scripts execute directly). Targeting
// chrome69 down-levels syntax for the Tizen 5.5 webview; globalThis is shimmed
// in index.html.
export default defineConfig({
  base: './',
  define: {
    __TELLIO_PLATFORM__: JSON.stringify('tizen'),
  },
  plugins: [react(), viteSingleFile()],
  resolve: {
    alias: {
      // ⚠️ 70% DO BUNDLE DA TV ERA CÓDIGO INALCANÇÁVEL. `browserVideo.ts` importa
      // `hls.js` + `dashjs` estaticamente, e `createPlayer` checa
      // `hasTizenAvplay()` PRIMEIRO — num painel Samsung o motor de browser
      // nunca é construído. Medido nos dois sentidos:
      //     COM ... 2.030 KB (gzip 620)   SEM ... 618 KB (gzip 194)
      // 1.412 KB que o Chromium ~69 da TV parseia e compila a CADA abertura,
      // porque `viteSingleFile` inlina tudo num só arquivo (sem code-splitting,
      // sem cache de módulo entre execuções).
      // O stub lança em vez de virar silêncio — ver o comentário lá.
      './browserVideo': fileURLToPath(new URL('./src/player/browserVideo.tizen.ts', import.meta.url)),
    },
  },
  build: {
    target: 'chrome69',
    outDir: 'dist',
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
