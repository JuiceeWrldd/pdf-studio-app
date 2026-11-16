import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const emptyNodeModule = fileURLToPath(new URL('./src/lib/empty-node-module.ts', import.meta.url));

export default defineConfig({
  // Rutas relativas: la carpeta dist/ funciona en cualquier hosting estático.
  base: './',
  // Puerto propio y fijo: el navegador separa el almacenamiento por dirección
  // (origen), así PDF Studio no comparte nada con otros proyectos en localhost.
  server: { port: 5190, strictPort: true },
  preview: { port: 4173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 3500 },
  worker: { format: 'es' },
  resolve: {
    // qpdf-wasm solo usa estos módulos de Node.js fuera del navegador.
    alias: { fs: emptyNodeModule, path: emptyNodeModule, crypto: emptyNodeModule },
  },
});
