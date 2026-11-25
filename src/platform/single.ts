// Versión de un solo archivo HTML (npm run build:single), que se abre con
// doble clic sin servidor. Al abrir un archivo local (file://) el navegador no
// deja leer otros archivos ni crear workers desde archivos, así que todo va
// dentro del HTML: los workers como código que se convierte en "blob" y los
// recursos de pdf.js como datos incrustados.
//
// Los workers se compilan como scripts clásicos (no módulos): desde un archivo
// local, el navegador no deja crear workers de módulo a partir de un "blob".

import PdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&inline';
import embedded from 'virtual:pdfjs-assets';
import DiffWorker from '../lib/compare/diff.worker.ts?worker&inline';
import QpdfWorker from '../lib/qpdf.worker.ts?worker&inline';
import ScanWorker from '../lib/scan/scan.worker.ts?worker&inline';

export const SINGLE_FILE = true;

export function createQpdfWorker(): Worker {
  return new QpdfWorker();
}

export function createScanWorker(): Worker {
  return new ScanWorker();
}

export function createDiffWorker(): Worker {
  return new DiffWorker();
}

/** Worker de pdf.js creado desde el código incrustado (pdf.js lo usa como "port"). */
export function pdfjsWorkerOptions(): { src?: string; port?: Worker } {
  return { port: new PdfjsWorker() };
}

function decode(base64: string): Uint8Array {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/**
 * Una de las fuentes estándar de pdf.js, desde los datos incrustados en el HTML.
 * La fuente "Sencilla" (Liberation Sans) usa esa misma copia: no va dos veces.
 */
export function standardFontUrl(name: string): string {
  const data = (embedded as Record<string, Record<string, string>>).standardFontDataUrl?.[name];
  if (!data) throw new Error(`Falta la fuente ${name}`);
  return `data:font/ttf;base64,${data}`;
}

/** Entrega a pdf.js sus recursos desde los datos incrustados en el HTML. */
class EmbeddedDataFactory {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const data = (embedded as Record<string, Record<string, string>>)[kind]?.[filename];
    if (!data) throw new Error(`Falta el recurso ${kind}/${filename}`);
    return decode(data);
  }
}

export function pdfjsResourceOptions(): Record<string, unknown> {
  return {
    // Las direcciones no se usan (los datos salen de EmbeddedDataFactory),
    // pero pdf.js necesita que existan para pedir los recursos.
    cMapUrl: 'pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: 'pdfjs/standard_fonts/',
    wasmUrl: 'pdfjs/wasm/',
    useWorkerFetch: false,
    BinaryDataFactory: EmbeddedDataFactory,
    // Sin perfiles de color ICC: pdf.js convierte CMYK con su fórmula propia.
  };
}

/** La versión de un solo archivo no se instala, así que no recibe del menú Compartir. */
export async function takeSharedFiles(): Promise<File[]> {
  return [];
}

export function registerServiceWorker(): void {
  // Un archivo abierto con doble clic no puede tener service worker (ni lo necesita).
}
