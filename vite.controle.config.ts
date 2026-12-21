import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** A página do celular (`src/controle`), num arquivo só: é a TV que a entrega. */
export default defineConfig({
  root: resolve(__dirname, 'src/controle'),
  plugins: [
    viteSingleFile(),
    { name: 'nome', enforce: 'post', generateBundle(_o, b) { b['index.html'].fileName = 'controle.html'; } },
  ],
  build: { target: 'es2019', outDir: resolve(__dirname, 'dist-web'), emptyOutDir: false },
});
