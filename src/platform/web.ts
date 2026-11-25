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

/**
 * Dirección de una de las fuentes estándar de pdf.js (public/pdfjs/standard_fonts/).
 * La fuente "Sencilla" (Liberation Sans) usa esa misma copia: no va dos veces en la app.
 */
export function standardFontUrl(name: string): string {
  return assetUrl('standard_fonts') + name;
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
 * Archivos que llegaron desde el menú Compartir del celular (share_target):
 * el service worker los tiene solo en memoria y los entrega una vez. Devuelve
 * una lista vacía si no hay ninguno (por ejemplo, si el celular cerró el
 * service worker antes de que la app los pidiera).
 */
export async function takeSharedFiles(): Promise<File[]> {
  if (!('serviceWorker' in navigator)) return [];
  const worker = navigator.serviceWorker.controller
    ?? (await Promise.race([navigator.serviceWorker.ready, new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))]))?.active;
  if (!worker) return [];
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve([]), 5000);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      channel.port1.close();
      const files = (event.data?.files ?? []) as unknown[];
      resolve(files.filter((file): file is File => file instanceof File));
    };
    worker.postMessage({ type: 'pedir-compartidos' }, [channel.port2]);
  });
}

/**
 * Base de PWA: registra el service worker, que guarda en caché SOLO los
 * archivos de la app (nunca documentos ni datos). Solo en la versión
 * compilada; durante el desarrollo (npm run dev) no se usa.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;
  void (async () => {
    let registration: ServiceWorkerRegistration;
    try {
      registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    } catch {
      return; // sin service worker la app funciona igual, solo que necesita el servidor
    }
    // Al instalarse, el service worker guarda solo lo esencial para abrir la
    // app. Con la app ya en pantalla se le pide que guarde el resto (código de
    // las herramientas, qpdf, fuentes, recursos de pdf.js) en
    // segundo plano, para que todo funcione después sin internet. Se le pide
    // también a una versión nueva que esté esperando para reemplazar a la actual.
    const ask = (worker: ServiceWorker | null) => worker?.postMessage({ type: 'guardar-resto' });
    const whenInstalled = (worker: ServiceWorker | null) => {
      if (!worker) return;
      if (worker.state !== 'installing') return ask(worker);
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' || worker.state === 'activated') ask(worker);
      });
    };
    whenInstalled(registration.installing);
    ask(registration.waiting);
    ask(registration.active);
    registration.addEventListener('updatefound', () => whenInstalled(registration.installing));
  })();
}
