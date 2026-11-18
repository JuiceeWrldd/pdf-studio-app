// Versión normal de la app (carpeta dist/, servida por un servidor o un
// hosting estático). Los workers son archivos aparte y los recursos de pdf.js
// se leen de la carpeta pdfjs/ de la propia app.
//
// La versión de un solo archivo HTML usa single.ts en su lugar (ver
// vite.config.ts): ahí todo va dentro del mismo archivo.

import pdfjsWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

export const SINGLE_FILE = false;

export function createQpdfWorker(): Worker {
  return new Worker(new URL('../lib/qpdf.worker.ts', import.meta.url), { type: 'module' });
}

export function createScanWorker(): Worker {
  return new Worker(new URL('../lib/scan/scan.worker.ts', import.meta.url), { type: 'module' });
}

export function createDiffWorker(): Worker {
  return new Worker(new URL('../lib/compare/diff.worker.ts', import.meta.url), { type: 'module' });
}

/** Dónde está el worker de pdf.js: aquí, su archivo empaquetado en la app. */
export function pdfjsWorkerOptions(): { src?: string; port?: Worker } {
  return { src: pdfjsWorkerUrl };
}

function assetUrl(folder: string): string {
  return new URL(`pdfjs/${folder}/`, document.baseURI).href;
}

/** Opciones de pdf.js para leer sus recursos (mapas de caracteres, fuentes, WebAssembly). */
export function pdfjsResourceOptions(): Record<string, unknown> {
  return {
    cMapUrl: assetUrl('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assetUrl('standard_fonts'),
    wasmUrl: assetUrl('wasm'),
    iccUrl: assetUrl('iccs'),
  };
}

/**
 * Base de PWA: registra el service worker, que guarda en caché SOLO los
 * archivos de la app (nunca documentos ni datos). Solo en la versión
 * compilada; durante el desarrollo (npm run dev) no se usa.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
    /* sin service worker la app funciona igual, solo que necesita el servidor */
  });
}
