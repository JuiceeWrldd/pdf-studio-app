// Convierte una página de PDF en una imagen JPEG (para comprimir, para la
// marca de agua no removible y para tapar datos).

import type { PDFDocumentProxy } from 'pdfjs-dist';
import { canvasToBlob } from './images';
import { renderPage } from './thumbnails';

export interface RasterOptions {
  /** Resolución en puntos por pulgada (72 = tamaño de pantalla). */
  dpi: number;
  /** Calidad JPEG entre 0 y 1. */
  quality: number;
  /** Tope de píxeles por página para no agotar la memoria (páginas enormes). */
  maxPixels?: number;
  /**
   * Dibujo opcional encima de la página antes de guardarla. `scale` son los
   * píxeles del canvas por cada punto PDF.
   */
  draw?: (ctx: CanvasRenderingContext2D, scale: number, box: { width: number; height: number }) => void;
}

export interface RasterPage {
  jpeg: Uint8Array<ArrayBuffer>;
  /** Tamaño de la página tal como se ve, en puntos PDF. */
  width: number;
  height: number;
}

export async function rasterizePage(
  doc: PDFDocumentProxy,
  pageNumber: number,
  options: RasterOptions,
): Promise<RasterPage> {
  const view = (await doc.getPage(pageNumber)).getViewport({ scale: 1 });
  const box = { width: view.width, height: view.height };
  const wanted = options.dpi / 72;
  const maxPixels = options.maxPixels ?? 40_000_000;
  const scale = wanted * Math.min(1, Math.sqrt(maxPixels / (box.width * box.height * wanted * wanted)));

  const canvas = await renderPage(doc, pageNumber, { scale });
  let blob: Blob;
  try {
    if (options.draw) options.draw(canvas.getContext('2d')!, canvas.width / box.width, box);
    blob = await canvasToBlob(canvas, 'image/jpeg', options.quality);
  } finally {
    // Se libera el lienzo antes de seguir con la página siguiente, aunque haya fallado.
    canvas.width = canvas.height = 0;
  }
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), ...box };
}
