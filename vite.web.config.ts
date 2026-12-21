import { existsSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function flattenWebIndex() {
  return {
    name: 'flatten-web-index',
    writeBundle(options: { dir?: string }) {
      const outDir = options.dir ?? resolve(__dirname, 'dist-web');
      const nestedIndex = resolve(outDir, 'web', 'index.html');
      const flatIndex = resolve(outDir, 'index.html');
      if (!existsSync(nestedIndex)) return;
      renameSync(nestedIndex, flatIndex);
      rmSync(resolve(outDir, 'web'), { recursive: true, force: true });
    },
  };
}

/**
 * `npm run dev:web` serves the project root, whose `index.html` is the TIZEN
 * page (it loads Samsung's `webapis.js` and breaks in a browser). Every page
 * navigation — `/`, or a deep link such as `/series` after a reload — gets the
 * web entry instead. Assets and modules are untouched.
 */
function devWebEntry() {
  return {
    name: 'dev-web-entry',
    configureServer(server: { middlewares: { use: (fn: (req: { method?: string; url?: string; headers: Record<string, string | string[] | undefined> }, res: unknown, next: () => void) => void) => void } }) {
      server.middlewares.use((req, _res, next) => {
        const accept = String(req.headers.accept ?? '');
        if (req.method === 'GET' && accept.includes('text/html') && !/\.\w+($|\?)/.test(req.url ?? '')) req.url = '/web/index.html';
        next();
      });
    },
  };
}

export default defineConfig({
  root: '.',
  base: '/',
  publicDir: 'public-web',
  define: {
    __TELLIO_PLATFORM__: JSON.stringify('web'),
  },
  plugins: [react(), flattenWebIndex(), devWebEntry()],
  build: {
    target: 'es2020',
    outDir: 'dist-web',
    manifest: true,
    rollupOptions: {
      input: resolve(__dirname, 'web/index.html'),
    },
  },
});
