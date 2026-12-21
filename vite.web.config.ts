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

export default defineConfig({
  root: '.',
  base: '/',
  publicDir: 'public-web',
  define: {
    __TELLIO_PLATFORM__: JSON.stringify('web'),
  },
  plugins: [react(), flattenWebIndex()],
  build: {
    target: 'es2020',
    outDir: 'dist-web',
    manifest: true,
    rollupOptions: {
      input: resolve(__dirname, 'web/index.html'),
    },
  },
});
